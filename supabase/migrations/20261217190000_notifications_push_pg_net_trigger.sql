-- Dispara push (e email) em cada INSERT / UPSERT de conteúdo em public.notifications.
-- Usa pg_net → Edge Functions (substitui o Database Webhook manual que falhava / foi removido).
-- Autenticação: app.settings.service_role_key e/ou app.settings.notifications_push_webhook_secret
-- (o mesmo padrão do cron emit-recurring-invoices).

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.tg_dispatch_notification_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, net
AS $$
DECLARE
  v_base text;
  v_key text;
  v_push_secret text;
  v_headers jsonb;
  v_body jsonb;
  v_type text;
  v_content_changed boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Só reenviar push quando o conteúdo muda (não em mark-as-read / archive).
    v_content_changed :=
      NEW.title IS DISTINCT FROM OLD.title
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.link IS DISTINCT FROM OLD.link
      OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
      OR NEW.category IS DISTINCT FROM OLD.category
      OR NEW.delivery_email IS DISTINCT FROM OLD.delivery_email;
    IF NOT v_content_changed THEN
      RETURN NEW;
    END IF;
    v_type := 'UPDATE';
  ELSE
    v_type := 'INSERT';
  END IF;

  v_base := NULLIF(current_setting('app.settings.supabase_url', true), '');
  IF v_base IS NULL OR length(trim(v_base)) = 0 THEN
    v_base := 'https://mrjftwvygqoimexwgclm.supabase.co';
  END IF;
  v_base := rtrim(v_base, '/');

  v_key := NULLIF(current_setting('app.settings.service_role_key', true), '');
  IF v_key IS NULL OR length(trim(v_key)) = 0 THEN
    v_key := NULLIF(current_setting('app.settings.anon_key', true), '');
  END IF;
  -- Fallback: anon JWT público do projecto (já no frontend). A edge function aceita iss=supabase.
  IF v_key IS NULL OR length(trim(v_key)) = 0 THEN
    v_key := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1yamZ0d3Z5Z3FvaW1leHdnY2xtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTk3MzEsImV4cCI6MjA5MjYzNTczMX0.VzhclH9Pc4QGiCkOexoK2563IXCy1l97RxUjnTF-8oQ';
  END IF;

  v_push_secret := NULLIF(current_setting('app.settings.notifications_push_webhook_secret', true), '');

  v_headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || v_key,
    'apikey', v_key
  );
  IF v_push_secret IS NOT NULL AND length(trim(v_push_secret)) > 0 THEN
    v_headers := v_headers || jsonb_build_object(
      'x-notification-push-secret', v_push_secret
    );
  END IF;

  v_body := jsonb_build_object(
    'type', v_type,
    'table', TG_TABLE_NAME,
    'schema', TG_TABLE_SCHEMA,
    'record', to_jsonb(NEW),
    'old_record', CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END
  );

  -- Push OneSignal (PWA / nativo) — INSERT e UPSERT de conteúdo
  PERFORM net.http_post(
    url := v_base || '/functions/v1/notifications-push',
    headers := v_headers,
    body := v_body,
    timeout_milliseconds := 5000
  );

  -- Email Brevo só em INSERT (evitar duplicados em mark/update de estado)
  IF TG_OP = 'INSERT' THEN
    PERFORM net.http_post(
      url := v_base || '/functions/v1/notifications-email',
      headers := v_headers,
      body := v_body,
      timeout_milliseconds := 5000
    );
  END IF;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Nunca bloquear o INSERT de notificações por falha de rede/push
    RAISE WARNING 'tg_dispatch_notification_delivery: %', SQLERRM;
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.tg_dispatch_notification_delivery() IS
  'Após INSERT/UPSERT de conteúdo em notifications, chama notifications-push e notifications-email via pg_net.';

DROP TRIGGER IF EXISTS trg_notifications_push_webhook ON public.notifications;
DROP TRIGGER IF EXISTS trg_dispatch_notification_push ON public.notifications;
DROP TRIGGER IF EXISTS trg_dispatch_notification_delivery ON public.notifications;

CREATE TRIGGER trg_dispatch_notification_delivery
  AFTER INSERT OR UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_dispatch_notification_delivery();

-- Limpar função antiga se existir
DROP FUNCTION IF EXISTS public.tg_dispatch_notification_push() CASCADE;

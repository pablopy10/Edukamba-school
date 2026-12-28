-- Um insert em notifications gera no máximo um push e um email.
-- Também volta a notificar a matrícula quando o estado passa a ACTIVE.

CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('push', 'email')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, channel)
);

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.claim_notification_delivery(
  p_notification_id uuid,
  p_channel text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted integer;
BEGIN
  IF p_notification_id IS NULL OR p_channel IS NULL OR p_channel NOT IN ('push', 'email') THEN
    RETURN false;
  END IF;

  INSERT INTO public.notification_deliveries (notification_id, channel)
  VALUES (p_notification_id, p_channel)
  ON CONFLICT DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_notification_delivery(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_delivery(uuid, text) TO service_role;
GRANT SELECT, INSERT, DELETE ON public.notification_deliveries TO service_role;

-- Matrícula aprovada: a app grava ACTIVE. O trigger antigo esperava 'approved'.
DROP TRIGGER IF EXISTS trg_enrollment_approved_notify ON public.enrollments;
DROP TRIGGER IF EXISTS trg_notify_enrollment ON public.enrollments;

CREATE TRIGGER trg_notify_enrollment
AFTER INSERT OR UPDATE OF status ON public.enrollments
FOR EACH ROW
EXECUTE FUNCTION public.tg_notify_enrollment();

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

  PERFORM net.http_post(
    url := v_base || '/functions/v1/notifications-push',
    headers := v_headers,
    body := v_body,
    timeout_milliseconds := 15000
  );

  IF TG_OP = 'INSERT' THEN
    PERFORM net.http_post(
      url := v_base || '/functions/v1/notifications-email',
      headers := v_headers,
      body := v_body,
      timeout_milliseconds := 15000
    );
  END IF;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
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

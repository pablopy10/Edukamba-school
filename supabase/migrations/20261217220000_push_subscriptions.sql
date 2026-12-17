-- Subscrições OneSignal por utilizador (PWA / nativo).
-- O envio usa estes ids directamente, sem depender do External ID ficar ligado no OneSignal.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  onesignal_subscription_id text NOT NULL UNIQUE,
  platform text NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android', 'ios')),
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users read own push subscriptions"
  ON public.push_subscriptions FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users delete own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users delete own push subscriptions"
  ON public.push_subscriptions FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- O mesmo dispositivo pode mudar de conta: o registo passa para o utilizador autenticado.
CREATE OR REPLACE FUNCTION public.register_push_subscription(
  p_subscription_id text,
  p_platform text DEFAULT 'web',
  p_user_agent text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_subscription_id IS NULL OR length(trim(p_subscription_id)) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.push_subscriptions (user_id, onesignal_subscription_id, platform, user_agent, updated_at)
  VALUES (
    auth.uid(),
    trim(p_subscription_id),
    CASE WHEN p_platform IN ('web', 'android', 'ios') THEN p_platform ELSE 'web' END,
    left(p_user_agent, 500),
    now()
  )
  ON CONFLICT (onesignal_subscription_id) DO UPDATE
    SET user_id = EXCLUDED.user_id,
        platform = EXCLUDED.platform,
        user_agent = EXCLUDED.user_agent,
        updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_subscription(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_push_subscription(text, text, text) TO authenticated;

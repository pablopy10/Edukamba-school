-- Remover webhooks duplicados do Dashboard (payload vazio / triple-fire).
-- O trigger pg_net trg_dispatch_notification_delivery já cobre push + email.
DROP TRIGGER IF EXISTS "notifications" ON public.notifications;
DROP TRIGGER IF EXISTS "emails notifications" ON public.notifications;

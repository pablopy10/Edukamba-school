import { supabase } from "@/integrations/supabase/client";

type NotificationPayload = {
  recipient_id: string;
  school_id: string | null;
  title: string;
  description: string;
  category: string;
  link?: string;
};

/**
 * Insere notificação na tabela `notifications`.
 * O push/email são disparados pelo trigger `trg_dispatch_notification_delivery`
 * (pg_net → edge functions `notifications-push` / `notifications-email`).
 */
export async function sendNotificationWithPush(payload: NotificationPayload): Promise<void> {
  const { error } = await supabase.from("notifications").insert(payload);
  if (error) throw error;
}

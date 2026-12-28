import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

export type NotificationDeliveryChannel = "push" | "email";

/** Reserva o canal desta notificação. `false` significa que já foi entregue. */
export async function claimNotificationDelivery(
  admin: SupabaseClient,
  notificationId: string | null | undefined,
  channel: NotificationDeliveryChannel,
): Promise<boolean> {
  const id = notificationId?.trim();
  if (!id) return true;

  const { data, error } = await admin.rpc("claim_notification_delivery", {
    p_notification_id: id,
    p_channel: channel,
  });

  if (error) {
    // Sem a migração, o envio continua para não silenciar push/email.
    console.warn("claim_notification_delivery falhou", channel, id, error.message);
    return true;
  }

  return data === true;
}

/** Liberta a reserva quando o envio falhou, para um retry poder tentar de novo. */
export async function releaseNotificationDelivery(
  admin: SupabaseClient,
  notificationId: string | null | undefined,
  channel: NotificationDeliveryChannel,
): Promise<void> {
  const id = notificationId?.trim();
  if (!id) return;

  const { error } = await admin
    .from("notification_deliveries")
    .delete()
    .eq("notification_id", id)
    .eq("channel", channel);

  if (error) {
    console.warn("release notification delivery falhou", channel, id, error.message);
  }
}

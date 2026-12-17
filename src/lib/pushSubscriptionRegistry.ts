import { supabase } from "@/integrations/supabase/client";

export type PushPlatform = "web" | "android" | "ios";

let lastRegistered: string | null = null;

/** Associa o id de subscrição OneSignal deste dispositivo ao utilizador autenticado. */
export async function registerPushSubscription(subscriptionId: string, platform: PushPlatform): Promise<void> {
  const id = subscriptionId.trim();
  if (!id) return;

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const key = `${session?.user?.id ?? ""}:${id}`;
  if (!session?.user?.id || key === lastRegistered) return;

  const { error } = await supabase.rpc("register_push_subscription" as never, {
    p_subscription_id: id,
    p_platform: platform,
    p_user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
  } as never);

  if (error) {
    console.warn("[push] register_push_subscription failed", error);
    return;
  }
  lastRegistered = key;
}

import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { shouldInitializeOneSignalNative, setOneSignalNativeExternalUser } from "@/lib/oneSignalNative";
import { setOneSignalExternalUser, shouldInitializeOneSignalWeb } from "@/lib/oneSignalWeb";
import { initNativePush, isNativePlatform } from "@/lib/nativePush";
import { initDeepLinkHandler, resolveNotificationPath } from "@/lib/deepLink";

/**
 * Liga o External ID OneSignal (= user id Supabase) à sessão (web react-onesignal e/ou Cordova nativo).
 * Subscrição: Perfil › Preferências › Notificações push (guardar).
 */
export function OneSignalWebBridge() {
  const lastUserRef = useRef<string | undefined>(undefined);
  const navigate = useNavigate();
  const listenersAttached = useRef(false);

  useEffect(() => {
    // Inicializar handler de deep links uma única vez (Universal Links + custom scheme)
    void initDeepLinkHandler(navigate);

    const attachListeners = async () => {
      if (listenersAttached.current) return;
      listenersAttached.current = true;

      const handleClick = (event: any) => {
        const data = event?.notification?.additionalData;
        const fromData = typeof data?.link === "string" ? data.link : null;
        // Cold start / OS launch: OneSignal pode expor a URL em launchURL em vez de additionalData.
        const launchUrl =
          (typeof event?.notification?.launchURL === "string" && event.notification.launchURL) ||
          (typeof event?.result?.url === "string" && event.result.url) ||
          null;
        const path = resolveNotificationPath(fromData || launchUrl);
        if (path) navigate(path);
      };

      if (shouldInitializeOneSignalWeb()) {
        const { default: OneSignal } = await import("react-onesignal");
        OneSignal.Notifications.addEventListener("click", handleClick);
      }

      if (shouldInitializeOneSignalNative()) {
        try {
          const mod = await import("onesignal-cordova-plugin");
          const OneSignal = mod.default;
          if (OneSignal?.Notifications?.addEventListener) {
            OneSignal.Notifications.addEventListener("click", handleClick);
          }
        } catch (e) {
          console.warn("Failed to attach native onesignal listener", e);
        }
      }
    };

    const run = async (userId: string | undefined) => {
      if (userId === lastUserRef.current) return;
      lastUserRef.current = userId;

      // iOS/Android: pedir permissão de push nativo via @capacitor/push-notifications PRIMEIRO.
      // Corre em background (void) para não bloquear o resto do fluxo.
      if (userId && isNativePlatform()) {
        void initNativePush();
      }

      if (shouldInitializeOneSignalWeb()) {
        // Liga External ID; o pedido de permissão de push é feito só com clique
        // explícito (EnablePushPrompt / Perfil) — browsers e iOS bloqueiam prompts silenciosos.
        await setOneSignalExternalUser(userId ?? null);
      }

      // OneSignal Cordova plugin: inicializar e associar utilizador.
      // applyNativePushPreference NÃO é awaited para evitar hang se o Cordova callback não responder.
      if (shouldInitializeOneSignalNative()) {
        await setOneSignalNativeExternalUser(userId ?? null);
        if (userId) {
          const { applyNativePushPreference } = await import("@/lib/oneSignalNative");
          void applyNativePushPreference(true);
        }
      }

      void attachListeners();
    };

    // Em plataformas nativas, o listener deve sempre ser configurado (independente de env vars).
    if (!isNativePlatform() && !shouldInitializeOneSignalWeb() && !shouldInitializeOneSignalNative()) return;

    void supabase.auth.getSession().then(({ data }) => {
      void run(data.session?.user?.id);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_e, session) => {
      void run(session?.user?.id ?? undefined);
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  return null;
}

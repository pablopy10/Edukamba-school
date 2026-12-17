/**
 * Push web via OneSignal (browser). Ignorado em Capacitor: use `onesignal-cordova-plugin` no nativo.
 * Defina no .env: VITE_ONESIGNAL_APP_ID=<uuid do dashboard>
 * Opcional: VITE_ONESIGNAL_SAFARI_WEB_ID (Safari/iOS push web — formato web.onesignal.auto.*)
 */
import { Capacitor } from "@capacitor/core";
import type { AppLocale } from "@/i18n/constants";

const SW_PATH = "push/onesignal/OneSignalSDKWorker.js";
const SW_SCOPE = "/push/onesignal/";

export function onesignalWebAppIdConfigured(): boolean {
  return !!import.meta.env.VITE_ONESIGNAL_APP_ID?.trim();
}

export function shouldInitializeOneSignalWeb(): boolean {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform()) return false;
  return onesignalWebAppIdConfigured();
}

function safariWebId(): string | undefined {
  const id = import.meta.env.VITE_ONESIGNAL_SAFARI_WEB_ID?.trim();
  // Safari Web ID real começa por "web.onesignal" — não reutilizar o App ID UUID.
  if (!id || !id.startsWith("web.onesignal")) return undefined;
  return id;
}

let initPromise: Promise<void> | null = null;

export function initOneSignalWeb(): Promise<void> {
  if (!shouldInitializeOneSignalWeb()) return Promise.resolve();

  if (initPromise) return initPromise;

  const p = (async () => {
    const [{ default: OneSignal }] = await Promise.all([import("react-onesignal")]);

    await OneSignal.init({
      appId: import.meta.env.VITE_ONESIGNAL_APP_ID as string,
      allowLocalhostAsSecureOrigin: import.meta.env.DEV,
      autoRegister: false,
      serviceWorkerPath: SW_PATH,
      serviceWorkerParam: { scope: SW_SCOPE },
      ...(safariWebId() ? { safari_web_id: safariWebId() } : {}),
    });
  })().catch((err) => {
    initPromise = null;
    console.warn("[OneSignal web] init failed", err);
    throw err;
  });

  initPromise = p;
  return p;
}

/** Pedido nativo de permissão — deve correr cedo no clique (gesto do utilizador). */
async function requestBrowserNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) return "denied";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  try {
    return await Notification.requestPermission();
  } catch (err) {
    console.warn("[OneSignal web] Notification.requestPermission failed", err);
    return Notification.permission;
  }
}

async function ensurePushSubscription(): Promise<boolean> {
  const OneSignal = (await import("react-onesignal")).default;
  if (!OneSignal.Notifications.isPushSupported()) return false;

  // Alinha o estado interno do SDK com a permissão do browser.
  if (!OneSignal.Notifications.permission) {
    const granted = await OneSignal.Notifications.requestPermission();
    if (!granted && Notification.permission !== "granted") return false;
  }

  try {
    await OneSignal.User.PushSubscription.optIn();
  } catch (err) {
    console.warn("[OneSignal web] PushSubscription.optIn failed", err);
    return Notification.permission === "granted";
  }

  // optedIn pode demorar um tick a actualizar
  const sub = OneSignal.User.PushSubscription;
  if (sub.optedIn === false) {
    console.warn("[OneSignal web] subscription still opted out after optIn");
  }
  return Notification.permission === "granted";
}

/** Liga/desliga o utilizador autenticado ao OneSignal External ID (= auth user id). */
export async function setOneSignalExternalUser(authUserId: string | null): Promise<void> {
  if (!shouldInitializeOneSignalWeb()) return;

  try {
    await initOneSignalWeb();
  } catch {
    return;
  }

  const OneSignal = (await import("react-onesignal")).default;
  try {
    if (authUserId) {
      await OneSignal.login(authUserId);
      // Se o browser já deu permissão (ex.: tentativa anterior), completar a subscrição.
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          await OneSignal.User.PushSubscription.optIn();
        } catch {
          /* noop */
        }
      }
    } else {
      await OneSignal.logout();
    }
  } catch {
    // Evitar quebrar a app se o dashboard / domínio ainda não estiverem configurados
  }
}

/** @returns false se o utilizador quis activar push mas não foi possível (permissão/SW). */
export async function applyWebPushPreference(wantPush: boolean): Promise<boolean> {
  if (!shouldInitializeOneSignalWeb()) return true;

  if (!wantPush) {
    try {
      await initOneSignalWeb();
      const OneSignal = (await import("react-onesignal")).default;
      await OneSignal.User.PushSubscription.optOut();
      return true;
    } catch {
      return true;
    }
  }

  // 1) Pedir permissão do browser IMEDIATAMENTE (preservar gesto do clique).
  //    Não await init antes — browsers cancelam o prompt se o gesto expirar.
  const browserPerm = await requestBrowserNotificationPermission();
  if (browserPerm !== "granted") return false;

  // 2) Só depois inicializar / sincronizar OneSignal e opt-in.
  try {
    await initOneSignalWeb();
  } catch {
    /* Ex.: "App not configured for web push" se o init falhar no dashboard/domínio */
    return false;
  }

  return ensurePushSubscription();
}

/** Segmentation tag (`language`) para mensagens por idioma no dashboard OneSignal. */
export async function setOneSignalLanguageTag(locale: AppLocale | null): Promise<void> {
  if (!locale || !shouldInitializeOneSignalWeb()) return;

  try {
    await initOneSignalWeb();
  } catch {
    return;
  }

  const OneSignal = (await import("react-onesignal")).default;
  try {
    OneSignal.User.addTags({ language: locale });
  } catch {
    /* noop */
  }
}

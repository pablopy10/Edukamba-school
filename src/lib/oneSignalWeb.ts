/**
 * Push web via OneSignal (browser). Ignorado em Capacitor: use `onesignal-cordova-plugin` no nativo.
 * Defina no .env: VITE_ONESIGNAL_APP_ID=<uuid do dashboard>
 * Opcional: VITE_ONESIGNAL_SAFARI_WEB_ID (Safari/iOS push web — formato web.onesignal.auto.*)
 *
 * Service worker: partilhamos `/sw.js` (PWA offline + OneSignal) no scope `/`
 * para a subscrição push ficar no worker que controla a app.
 */
import { Capacitor } from "@capacitor/core";
import type { AppLocale } from "@/i18n/constants";
import { registerPushSubscription } from "@/lib/pushSubscriptionRegistry";

/** Mesmo ficheiro que o PWA offline — OneSignal faz importScripts lá dentro. */
const SW_PATH = "sw.js";
const SW_SCOPE = "/";

/** Origem exacta configurada no painel OneSignal (Site URL). */
const DEFAULT_ONESIGNAL_WEB_ORIGIN = "https://www.edukamba.com";

export function onesignalWebAppIdConfigured(): boolean {
  return !!import.meta.env.VITE_ONESIGNAL_APP_ID?.trim();
}

export function onesignalWebOrigin(): string {
  const fromEnv = (import.meta.env.VITE_ONESIGNAL_WEB_ORIGIN as string | undefined)?.trim();
  return (fromEnv || DEFAULT_ONESIGNAL_WEB_ORIGIN).replace(/\/$/, "");
}

/** O SDK recusa qualquer origem diferente do Site URL (localhost incluído). */
export function isOneSignalWebOrigin(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.origin === onesignalWebOrigin();
}

export function shouldInitializeOneSignalWeb(): boolean {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform()) return false;
  if (!onesignalWebAppIdConfigured()) return false;
  return isOneSignalWebOrigin();
}

function safariWebId(): string | undefined {
  const id = import.meta.env.VITE_ONESIGNAL_SAFARI_WEB_ID?.trim();
  if (!id || !id.startsWith("web.onesignal")) return undefined;
  return id;
}

let initPromise: Promise<void> | null = null;
let lastInitError: string | null = null;
let pushChangeListenerAttached = false;

/** Mensagem do último `OneSignal.init` falhado (ex.: app sem plataforma Web configurada). */
export function getOneSignalWebInitError(): string | null {
  return lastInitError;
}

function initErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAlreadyInitializedError(err: unknown): boolean {
  return /already initialized/i.test(initErrorMessage(err));
}

export function initOneSignalWeb(): Promise<void> {
  if (!shouldInitializeOneSignalWeb()) return Promise.resolve();

  if (initPromise) return initPromise;

  const p = (async () => {
    const [{ default: OneSignal }] = await Promise.all([import("react-onesignal")]);

    try {
      await OneSignal.init({
        appId: import.meta.env.VITE_ONESIGNAL_APP_ID as string,
        allowLocalhostAsSecureOrigin: false,
        autoRegister: false,
        serviceWorkerPath: SW_PATH,
        serviceWorkerParam: { scope: SW_SCOPE },
        ...(safariWebId() ? { safari_web_id: safariWebId() } : {}),
      });
    } catch (err) {
      // Um segundo init (HMR / retry) não deve voltar a falhar o fluxo de push.
      if (!isAlreadyInitializedError(err)) throw err;
    }
    lastInitError = null;

    if (!pushChangeListenerAttached) {
      pushChangeListenerAttached = true;
      OneSignal.User.PushSubscription.addEventListener("change", (event) => {
        const id = event?.current?.id;
        if (id && event.current.optedIn) void registerPushSubscription(id, "web");
      });
    }
  })().catch((err) => {
    // Manter a promise rejeitada: o SDK fica a meio e um novo init rebenta com "already initialized".
    lastInitError = initErrorMessage(err);
    console.error("[OneSignal web] init failed", err);
    throw err;
  });

  initPromise = p;
  return p;
}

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

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Espera até existir Subscription ID OneSignal (token push registado). */
async function waitForPushSubscriptionId(timeoutMs = 8000): Promise<string | null> {
  const OneSignal = (await import("react-onesignal")).default;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const id = OneSignal.User.PushSubscription.id;
    if (id) return id;
    await sleep(250);
  }
  return OneSignal.User.PushSubscription.id ?? null;
}

async function ensurePushSubscription(): Promise<boolean> {
  const OneSignal = (await import("react-onesignal")).default;
  if (!OneSignal.Notifications.isPushSupported()) return false;

  if (!OneSignal.Notifications.permission) {
    const granted = await OneSignal.Notifications.requestPermission();
    if (!granted && Notification.permission !== "granted") return false;
  }

  try {
    await OneSignal.User.PushSubscription.optIn();
  } catch (err) {
    console.warn("[OneSignal web] PushSubscription.optIn failed", err);
  }

  const subId = await waitForPushSubscriptionId();
  if (!subId) {
    console.warn("[OneSignal web] sem PushSubscription.id após optIn");
    return false;
  }
  await registerPushSubscription(subId, "web");
  return true;
}

/**
 * Liga External ID (= auth user id) e garante subscrição se o browser já autorizou.
 * Ordem: init → (optIn se granted) → login — para o device ficar associado ao utilizador.
 */
export async function setOneSignalExternalUser(authUserId: string | null): Promise<void> {
  if (!shouldInitializeOneSignalWeb()) return;

  try {
    await initOneSignalWeb();
  } catch {
    return;
  }

  const OneSignal = (await import("react-onesignal")).default;
  try {
    if (!authUserId) {
      await OneSignal.logout();
      return;
    }

    let subId: string | null = null;
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        await OneSignal.User.PushSubscription.optIn();
        subId = await waitForPushSubscriptionId(4000);
      } catch {
        /* continua para login */
      }
    }

    if (subId) await registerPushSubscription(subId, "web");
    await OneSignal.login(authUserId);
  } catch (err) {
    console.warn("[OneSignal web] setOneSignalExternalUser failed", err);
  }
}

/** @returns false se o utilizador quis activar push mas não foi possível (permissão/SW). */
export async function applyWebPushPreference(
  wantPush: boolean,
  authUserId?: string | null,
): Promise<boolean> {
  if (!onesignalWebAppIdConfigured() || Capacitor.isNativePlatform()) return true;
  if (!isOneSignalWebOrigin()) return !wantPush;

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

  // 1) Permissão do browser no gesto do clique (antes de awaits longos).
  const browserPerm = await requestBrowserNotificationPermission();
  if (browserPerm !== "granted") return false;

  try {
    await initOneSignalWeb();
  } catch {
    return false;
  }

  const subscribed = await ensurePushSubscription();
  if (!subscribed) return false;

  // 2) Ligar External ID DEPOIS da subscrição existir (necessário para include_aliases).
  if (authUserId) {
    try {
      const OneSignal = (await import("react-onesignal")).default;
      await OneSignal.login(authUserId);
    } catch (err) {
      console.warn("[OneSignal web] login after subscribe failed", err);
      return false;
    }
  }

  return true;
}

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

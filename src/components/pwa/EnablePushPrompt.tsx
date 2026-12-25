import { useCallback, useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import {
  applyWebPushPreference,
  getOneSignalWebInitError,
  initOneSignalWeb,
  onesignalWebAppIdConfigured,
  shouldInitializeOneSignalWeb,
} from "@/lib/oneSignalWeb";
import { isStandalonePwa } from "@/lib/nativeApp";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const DISMISS_KEY = "edukamba_push_prompt_dismissed_at";
/** Depois de aceite no dispositivo, nunca voltar a mostrar o banner. */
const GRANTED_KEY = "edukamba_push_permission_granted";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

function wasDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const at = Number(raw);
    return Number.isFinite(at) && Date.now() - at < DISMISS_MS;
  } catch {
    return false;
  }
}

function markDismissed() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

function markGrantedPermanently() {
  try {
    localStorage.setItem(GRANTED_KEY, "1");
  } catch {
    /* ignore */
  }
}

function wasGrantedPermanently(): boolean {
  try {
    return localStorage.getItem(GRANTED_KEY) === "1";
  } catch {
    return false;
  }
}

function notificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

/**
 * Pedido explícito de push (obrigatório no iOS / browsers modernos).
 * Só browser/PWA — Capacitor usa o fluxo nativo.
 */
export function EnablePushPrompt() {
  const { t } = useTranslation("common");
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    if (!user?.id) {
      setVisible(false);
      return;
    }
    if (!onesignalWebAppIdConfigured() || !shouldInitializeOneSignalWeb()) {
      setVisible(false);
      return;
    }

    // Pré-aquecer o SDK para o clique em Activar não esperar pela rede (gesto do browser).
    void initOneSignalWeb().catch(() => undefined);

    const perm = notificationPermission();
    // Browser já autorizou → a sessão (OneSignalWebBridge) completa optIn+login.
    if (perm === "granted") {
      markGrantedPermanently();
      setVisible(false);
      return;
    }
    // Flag local obsoleto (ex.: aceite na UI sem Subscription OneSignal)
    if (wasGrantedPermanently() && (perm === "default" || perm === "denied")) {
      try {
        localStorage.removeItem(GRANTED_KEY);
      } catch {
        /* ignore */
      }
    }
    if (perm === "unsupported" || perm === "denied") {
      setVisible(false);
      return;
    }
    if (wasDismissedRecently()) {
      setVisible(false);
      return;
    }

    // iOS: push web só em PWA instalada
    const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (iOS && !isStandalonePwa()) {
      setVisible(false);
      return;
    }

    setVisible(true);
  }, [user?.id]);

  const dismiss = useCallback(() => {
    markDismissed();
    setVisible(false);
  }, []);

  const enable = useCallback(async () => {
    setBusy(true);
    try {
      // Pedido de permissão no gesto + optIn + login(external_id) para o OneSignal.
      const ok = await applyWebPushPreference(true, user?.id);
      const perm = notificationPermission();
      if (ok || perm === "granted") {
        markGrantedPermanently();
        toast({ title: t("pwa.push_enabled_title"), description: t("pwa.push_enabled_desc") });
        setVisible(false);
      } else {
        const initError = getOneSignalWebInitError();
        toast({
          title: t("pwa.push_denied_title"),
          description:
            perm === "denied"
              ? t("pwa.push_denied_blocked_desc")
              : initError
                ? t("pwa.push_service_unavailable_desc")
                : t("pwa.push_denied_desc"),
          variant: "destructive",
        });
        // Se o browser negou, não voltar a insistir já
        if (perm === "denied") markDismissed();
        setVisible(false);
      }
    } finally {
      setBusy(false);
    }
  }, [t, user?.id]);

  if (!visible) return null;

  return (
    <div
      className={cn(
        // Acima do InstallPwaBanner quando ambos existem (Android)
        "fixed inset-x-0 bottom-[calc(var(--mobile-bottom-nav-h)+max(1rem,var(--sab-r)))] z-[9996] mx-auto max-w-lg p-3",
      )}
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
    >
      <div className="rounded-2xl border bg-background p-4 shadow-lg">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Bell className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{t("pwa.push_prompt_title")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("pwa.push_prompt_desc")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => void enable()}>
                {t("pwa.push_prompt_cta")}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={dismiss}>
                {t("pwa.push_prompt_later")}
              </Button>
            </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted"
            aria-label={t("pwa.dismiss")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

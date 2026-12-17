import { useCallback, useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { isMobileAppExperience, isStandalonePwa } from "@/lib/nativeApp";
import { cn } from "@/lib/utils";

const DISMISS_KEY = "edukamba_pwa_install_dismissed_at";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const iOS = /iphone|ipad|ipod/i.test(ua);
  const safari = /safari/i.test(ua) && !/crios|fxios|edgios|opt/i.test(ua);
  return iOS && safari;
}

function wasDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return false;
    return Date.now() - at < DISMISS_MS;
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

/** Prompt de instalação PWA: Android nativo + guia iOS em 2 passos. */
export function InstallPwaBanner() {
  const { t } = useTranslation("common");
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIos, setShowIos] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    // Só mobile — nunca no desktop (Chrome desktop também dispara beforeinstallprompt)
    if (!isMobileBrowser()) return;
    if (isMobileAppExperience() || isStandalonePwa()) return;
    if (wasDismissedRecently()) return;

    if (isIosSafari()) {
      setShowIos(true);
      setVisible(true);
      return;
    }

    const onBip = (e: Event) => {
      e.preventDefault();
      if (!isMobileBrowser()) return;
      setDeferred(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener("beforeinstallprompt", onBip);
    return () => window.removeEventListener("beforeinstallprompt", onBip);
  }, []);

  const dismiss = useCallback(() => {
    markDismissed();
    setVisible(false);
    setDeferred(null);
    setShowIos(false);
  }, []);

  const installAndroid = useCallback(async () => {
    if (!deferred) return;
    try {
      await deferred.prompt();
      await deferred.userChoice;
    } catch {
      /* ignore */
    }
    dismiss();
  }, [deferred, dismiss]);

  if (!visible || Capacitor.isNativePlatform() || isStandalonePwa()) return null;

  if (showIos) {
    return (
      <div
        className="fixed inset-x-0 bottom-0 z-[9997] mx-auto max-w-lg p-3"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
      >
        <div className="rounded-2xl border bg-background p-4 shadow-lg">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">{t("pwa.install_ios_title")}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t("pwa.install_ios_push_hint")}</p>
            </div>
            <button type="button" onClick={dismiss} className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label={t("pwa.dismiss")}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <ol className="space-y-3 text-sm">
            <li className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                <Share className="h-4 w-4" />
              </span>
              <span>
                <span className="font-medium">1. </span>
                {t("pwa.install_ios_step1")}
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-bold">＋</span>
              <span>
                <span className="font-medium">2. </span>
                {t("pwa.install_ios_step2")}
              </span>
            </li>
          </ol>
        </div>
      </div>
    );
  }

  if (!deferred) return null;

  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-[9997] mx-auto flex max-w-lg items-center gap-3 border-t bg-background/95 px-4 py-3 shadow-lg backdrop-blur",
      )}
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{t("pwa.install_title")}</p>
        <p className="text-xs text-muted-foreground">{t("pwa.install_desc")}</p>
      </div>
      <Button type="button" size="sm" className="shrink-0 gap-1.5" onClick={() => void installAndroid()}>
        <Download className="h-3.5 w-3.5" />
        {t("pwa.install_cta")}
      </Button>
      <button type="button" onClick={dismiss} className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label={t("pwa.dismiss")}>
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

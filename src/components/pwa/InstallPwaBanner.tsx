import { useCallback, useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { isStandalonePwa } from "@/lib/nativeApp";
import { isMobileBrowser, usePwaInstall } from "@/hooks/usePwaInstall";
import { cn } from "@/lib/utils";

/** Não voltar a mostrar durante 7 dias após fechar. */
const DISMISS_KEY = "edukamba_pwa_install_dismissed_at";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
const LEGACY_SESSION_KEY = "edukamba_pwa_install_dismissed_session";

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
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Banner leve no fundo — não bloqueia a página (sem overlay modal).
 * Só em browser móvel; oculto na PWA / Capacitor.
 */
export function InstallPwaBanner() {
  const { t } = useTranslation("common");
  const { deferred, canPrompt, ios, alreadyInstalled, promptInstall } = usePwaInstall();
  const [visible, setVisible] = useState(false);
  const [showIosSteps, setShowIosSteps] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform() || alreadyInstalled || isStandalonePwa()) return;
    if (!isMobileBrowser()) return;
    if (wasDismissedRecently()) return;

    // Android: mostrar quando o browser oferecer instalação; iOS: guia leve.
    if (ios) {
      const tmr = window.setTimeout(() => setVisible(true), 1200);
      return () => window.clearTimeout(tmr);
    }
    if (canPrompt) setVisible(true);
  }, [alreadyInstalled, canPrompt, ios]);

  const dismiss = useCallback(() => {
    markDismissed();
    setVisible(false);
    setShowIosSteps(false);
  }, []);

  const onInstall = useCallback(async () => {
    if (ios) {
      setShowIosSteps(true);
      return;
    }
    const outcome = await promptInstall();
    if (outcome !== "unavailable") dismiss();
  }, [dismiss, ios, promptInstall]);

  if (!visible || Capacitor.isNativePlatform() || isStandalonePwa()) return null;

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-0 z-[80] flex justify-center p-3",
      )}
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
      role="dialog"
      aria-label={t("pwa.install_title")}
    >
      <div className="pointer-events-auto w-full max-w-lg rounded-2xl border border-border/80 bg-background/95 p-3.5 shadow-lg backdrop-blur-md">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">
              {ios ? t("pwa.install_ios_title") : t("pwa.install_title")}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {ios ? t("pwa.install_ios_push_hint") : t("pwa.install_desc")}
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={t("pwa.dismiss")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {ios && showIosSteps ? (
          <ol className="mt-3 space-y-2 text-xs text-muted-foreground">
            <li className="flex items-start gap-2">
              <Share className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-medium text-foreground">1. </span>
                {t("pwa.install_ios_step1")}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[10px] font-bold">＋</span>
              <span>
                <span className="font-medium text-foreground">2. </span>
                {t("pwa.install_ios_step2")}
              </span>
            </li>
          </ol>
        ) : null}

        <div className="mt-3 flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={dismiss}>
            {t("pwa.install_later")}
          </Button>
          {ios && showIosSteps ? (
            <Button type="button" size="sm" onClick={dismiss}>
              {t("pwa.dismiss")}
            </Button>
          ) : ios || deferred ? (
            <Button type="button" size="sm" className="gap-1.5" onClick={() => void onInstall()}>
              <Download className="h-3.5 w-3.5" />
              {t("pwa.install_cta")}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

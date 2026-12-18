import { useCallback, useEffect, useState } from "react";
import { Download, Share } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isMobileAppExperience, isStandalonePwa } from "@/lib/nativeApp";

/** Por sessão de browser — volta a aparecer na próxima visita ao site. */
const DISMISS_SESSION_KEY = "edukamba_pwa_install_dismissed_session";
/** Chave antiga (7 dias) — limpar para o diálogo voltar a aparecer. */
const LEGACY_DISMISS_KEY = "edukamba_pwa_install_dismissed_at";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

/** Telefone ou tablet. O Chrome no desktop também dispara beforeinstallprompt. */
function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  if (isIosDevice()) return true;
  return /Android/i.test(navigator.userAgent);
}

function wasDismissedThisSession(): boolean {
  try {
    return sessionStorage.getItem(DISMISS_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

function markDismissedThisSession() {
  try {
    sessionStorage.setItem(DISMISS_SESSION_KEY, "1");
  } catch {
    /* ignore */
  }
}

/** Diálogo de instalação ao entrar no site pelo telemóvel (cada nova sessão). */
export function InstallPwaBanner() {
  const { t } = useTranslation("common");
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    if (!isMobileBrowser()) return;
    if (isMobileAppExperience() || isStandalonePwa()) return;

    try {
      localStorage.removeItem(LEGACY_DISMISS_KEY);
    } catch {
      /* ignore */
    }
    if (wasDismissedThisSession()) return;

    const onIos = isIosDevice();
    setIos(onIos);

    // Pequeno atraso para a página montar antes do modal (Radix + mobile browsers).
    const openTimer = window.setTimeout(() => setOpen(true), 400);

    if (onIos) {
      return () => window.clearTimeout(openTimer);
    }

    const onBip = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
      setOpen(true);
    };
    window.addEventListener("beforeinstallprompt", onBip);
    return () => {
      window.clearTimeout(openTimer);
      window.removeEventListener("beforeinstallprompt", onBip);
    };
  }, []);

  const dismiss = useCallback(() => {
    markDismissedThisSession();
    setOpen(false);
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

  if (Capacitor.isNativePlatform() || isStandalonePwa()) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      <DialogContent className="max-w-[min(100%-1.5rem,24rem)] rounded-2xl z-[200]">
        <DialogHeader>
          <DialogTitle>{ios ? t("pwa.install_ios_title") : t("pwa.install_title")}</DialogTitle>
          <DialogDescription>
            {ios ? t("pwa.install_ios_push_hint") : t("pwa.install_desc")}
          </DialogDescription>
        </DialogHeader>

        {ios ? (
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
        ) : null}

        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          {!ios && deferred ? (
            <Button type="button" className="w-full gap-1.5" onClick={() => void installAndroid()}>
              <Download className="h-4 w-4" />
              {t("pwa.install_cta")}
            </Button>
          ) : null}
          {!ios && !deferred ? (
            <p className="text-left text-sm text-muted-foreground">{t("pwa.install_android_hint")}</p>
          ) : null}
          <Button type="button" variant="outline" className="w-full" onClick={dismiss}>
            {t("pwa.install_later")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

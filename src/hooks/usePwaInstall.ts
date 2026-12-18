import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { isMobileAppExperience, isStandalonePwa } from "@/lib/nativeApp";

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  if (isIosDevice()) return true;
  return /Android/i.test(navigator.userAgent);
}

/** Um único listener global — Landing + banner partilham o mesmo deferred prompt. */
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let bipBound = false;

function emit() {
  listeners.forEach((l) => l());
}

function bindBeforeInstallPrompt() {
  if (bipBound || typeof window === "undefined") return;
  bipBound = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  });
}

function subscribe(onStoreChange: () => void) {
  bindBeforeInstallPrompt();
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

function getDeferredSnapshot() {
  return deferredPrompt;
}

function getServerSnapshot() {
  return null;
}

/** Captura `beforeinstallprompt` e expõe install nativo (Android/Chrome). */
export function usePwaInstall() {
  const deferred = useSyncExternalStore(subscribe, getDeferredSnapshot, getServerSnapshot);
  const [ios] = useState(() => isIosDevice());
  const alreadyInstalled = Capacitor.isNativePlatform() || isStandalonePwa() || isMobileAppExperience();

  useEffect(() => {
    bindBeforeInstallPrompt();
  }, []);

  const promptInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPrompt) return "unavailable";
    const current = deferredPrompt;
    try {
      await current.prompt();
      const { outcome } = await current.userChoice;
      deferredPrompt = null;
      emit();
      return outcome;
    } catch {
      return "unavailable";
    }
  }, [deferred]);

  return {
    deferred,
    canPrompt: Boolean(deferred),
    ios,
    alreadyInstalled,
    isMobile: isMobileBrowser(),
    promptInstall,
  };
}

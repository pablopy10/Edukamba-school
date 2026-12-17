import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { applyMobileAppExperienceClass } from "@/lib/nativeApp";

/** Regista o SW offline (só browser/PWA — nunca no Capacitor). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    applyMobileAppExperienceClass();

    const onChange = () => applyMobileAppExperienceClass();
    let mql: MediaQueryList | null = null;
    try {
      mql = window.matchMedia("(display-mode: standalone)");
      mql.addEventListener?.("change", onChange);
    } catch {
      /* ignore */
    }

    if (Capacitor.isNativePlatform()) {
      return () => mql?.removeEventListener?.("change", onChange);
    }
    if (!("serviceWorker" in navigator)) {
      return () => mql?.removeEventListener?.("change", onChange);
    }

    let cancelled = false;
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        if (cancelled) return;
        reg.update().catch(() => undefined);
      })
      .catch((err) => {
        console.warn("[PWA] SW register failed", err);
      });

    return () => {
      cancelled = true;
      mql?.removeEventListener?.("change", onChange);
    };
  }, []);

  return null;
}

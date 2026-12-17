import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/** Banner discreto no topo quando não há rede (browser/PWA). */
export function OfflineBanner() {
  const { t } = useTranslation("common");
  const [offline, setOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    setOffline(!navigator.onLine);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  if (Capacitor.isNativePlatform() || !offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed inset-x-0 top-0 z-[9998] flex items-center justify-center gap-2 border-b border-amber-500/40 bg-amber-500/95 px-3 py-2 text-center text-xs font-medium text-amber-950 shadow-sm",
      )}
      style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top, 0px))" }}
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{t("pwa.offline_banner")}</span>
    </div>
  );
}

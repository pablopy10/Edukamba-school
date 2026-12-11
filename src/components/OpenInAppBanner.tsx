/**
 * Banner "Abrir na app" — browsers móveis (Safari/Chrome), NÃO dentro do Capacitor.
 * Rotas bloqueadas partilham a lista com `nativeApp.ts`.
 * Sem auto-open agressivo: o utilizador escolhe "Abrir".
 */
import { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { NATIVE_BLOCKED_ROUTE_PREFIXES, normalizeAppPath } from "@/lib/nativeApp";

const APP_SCHEME = "edukamba";
const DISMISSED_KEY = "edukamba_app_banner_dismissed";

function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function buildAppUrl(pathname: string, search: string): string {
  const clean = pathname.replace(/^\//, "") || "dashboard";
  return `${APP_SCHEME}://${clean}${search || ""}`;
}

function isPathBlockedInNativeApp(pathname: string): boolean {
  const path = normalizeAppPath(pathname);
  return NATIVE_BLOCKED_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

export function OpenInAppBanner() {
  const location = useLocation();
  const [visible, setVisible] = useState(false);

  const pathBlocked = isPathBlockedInNativeApp(location.pathname);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    if (!isMobileBrowser()) return;
    if (sessionStorage.getItem(DISMISSED_KEY)) return;
    if (isPathBlockedInNativeApp(location.pathname)) {
      setVisible(false);
      return;
    }
    setVisible(true);
  }, [location.pathname]);

  if (!visible || pathBlocked || Capacitor.isNativePlatform()) return null;

  const handleOpen = () => {
    if (isPathBlockedInNativeApp(location.pathname)) return;
    window.location.href = buildAppUrl(location.pathname, location.search);
  };

  const handleDismiss = () => {
    sessionStorage.setItem(DISMISSED_KEY, "1");
    setVisible(false);
  };

  return (
    <div
      className="fixed inset-x-0 top-0 z-[9999] flex items-center gap-3 bg-slate-800 px-4 py-3 text-white shadow-lg"
      style={{ paddingTop: "max(12px, env(safe-area-inset-top, 0px))" }}
    >
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[13px] font-bold text-slate-50">
          Edu<span className="text-amber-500">kamba</span>
        </p>
        <p className="m-0 text-xs leading-snug text-slate-400">Abrir na aplicação móvel</p>
      </div>

      <button
        type="button"
        onClick={handleOpen}
        className="shrink-0 whitespace-nowrap rounded-full bg-amber-500 px-4 py-2 text-[13px] font-bold text-white"
      >
        Abrir
      </button>

      <button
        type="button"
        onClick={handleDismiss}
        className="shrink-0 bg-transparent p-1 text-lg leading-none text-slate-400"
        aria-label="Fechar"
      >
        ×
      </button>
    </div>
  );
}

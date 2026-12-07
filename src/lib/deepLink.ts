/**
 * Deep link handler para Capacitor iOS/Android.
 *
 * Suporta dois formatos:
 *  - Universal Links / App Links: https://www.edukamba.com/propinas
 *  - Custom URL scheme:          edukamba://propinas
 *
 * Paths legados `/pagamentos` são reescritos para `/propinas`.
 * Chame `initDeepLinkHandler(navigate)` uma única vez após o app estar montado.
 */
import { Capacitor } from "@capacitor/core";
import { rewriteLegacyPagamentosPath } from "@/lib/chargePortalLinks";

type NavigateFn = (path: string) => void;

function parsePath(url: string): string | null {
  try {
    const u = new URL(url);
    let path: string | null = null;
    // Custom scheme: edukamba://propinas → /propinas
    if (u.protocol === "edukamba:") {
      path = "/" + (u.host + u.pathname).replace(/^\/+/, "");
      if (u.search) path += u.search;
    } else if (u.hostname.includes("edukamba")) {
      path = (u.pathname || "/dashboard") + (u.search || "");
    }
    if (!path) return null;
    return rewriteLegacyPagamentosPath(path) || "/dashboard";
  } catch {
    return null;
  }
}

export async function initDeepLinkHandler(navigate: NavigateFn): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  try {
    const { App } = await import("@capacitor/app");

    App.addListener("appUrlOpen", (event) => {
      const path = parsePath(event.url);
      if (path) {
        console.log("[deepLink] open:", event.url, "→", path);
        navigate(path);
      }
    });
  } catch (e) {
    console.warn("[deepLink] @capacitor/app não disponível:", e);
  }
}

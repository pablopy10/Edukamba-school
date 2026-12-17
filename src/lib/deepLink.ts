/**
 * Deep link / notification link resolver for Capacitor, web and PWA.
 *
 * Accepts:
 *  - Relative SPA paths: `/propinas`, `/presencas?id=1`
 *  - Universal Links / App Links: https://www.edukamba.com/propinas
 *  - Custom URL scheme: edukamba://propinas
 *  - Email open wrapper: /app-open?path=/propinas
 *
 * Paths legados `/pagamentos` são reescritos para `/propinas`.
 * Chame `initDeepLinkHandler(navigate)` uma única vez após o app estar montado.
 */
import { Capacitor } from "@capacitor/core";
import { rewriteLegacyPagamentosPath } from "@/lib/chargePortalLinks";

type NavigateFn = (path: string) => void;

function canonicalizePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "/dashboard";
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  // Unwrap /app-open?path=/… used by email CTAs
  if (withSlash.startsWith("/app-open")) {
    try {
      const u = new URL(withSlash, "https://www.edukamba.com");
      const nested = u.searchParams.get("path");
      if (nested) return canonicalizePath(nested);
    } catch {
      /* fall through */
    }
  }
  return rewriteLegacyPagamentosPath(withSlash) || "/dashboard";
}

/**
 * Resolve a notification or deep-link string to an in-app SPA path.
 * Returns null when the input is empty or cannot be mapped to an app route.
 */
export function resolveNotificationPath(input: string | null | undefined): string | null {
  if (!input) return null;
  const raw = input.trim();
  if (!raw) return null;

  // Already a relative path (most DB triggers)
  if (raw.startsWith("/") && !/^\/\/[^/]/.test(raw)) {
    return canonicalizePath(raw);
  }

  try {
    const u = new URL(raw);
    let path: string | null = null;
    // Custom scheme: edukamba://propinas → /propinas
    if (u.protocol === "edukamba:") {
      path = "/" + (u.host + u.pathname).replace(/^\/+/, "");
      if (u.search) path += u.search;
    } else if (u.hostname.includes("edukamba")) {
      path = (u.pathname || "/dashboard") + (u.search || "");
    } else {
      return null;
    }
    return canonicalizePath(path);
  } catch {
    // Bare path without leading slash, e.g. "propinas"
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      return canonicalizePath(raw);
    }
    return null;
  }
}

export async function initDeepLinkHandler(navigate: NavigateFn): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  try {
    const { App } = await import("@capacitor/app");

    App.addListener("appUrlOpen", (event) => {
      const path = resolveNotificationPath(event.url);
      if (path) {
        console.log("[deepLink] open:", event.url, "→", path);
        navigate(path);
      }
    });
  } catch (e) {
    console.warn("[deepLink] @capacitor/app não disponível:", e);
  }
}

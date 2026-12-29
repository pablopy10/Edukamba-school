/** Normaliza o destino de `/app-open?path=` para um path SPA interno. */
export function normalizeAppOpenPath(raw: string | null | undefined): string {
  const path = (raw ?? "/dashboard").trim() || "/dashboard";
  const withSlash = path.startsWith("/") ? path : `/${path}`;
  if (withSlash.startsWith("//") || withSlash.includes("://")) return "/dashboard";
  return withSlash;
}

/** Fallback web: só aceita URL da mesma origem, senão usa origin+path. */
export function resolveAppOpenWebUrl(
  path: string,
  webParam: string | null | undefined,
  origin: string,
): string {
  if (webParam) {
    try {
      const url = new URL(webParam, origin);
      if (url.origin === origin) return url.toString();
    } catch {
      /* ignore invalid web param */
    }
  }
  return `${origin}${path}`;
}

/**
 * O custom scheme só faz sentido em telemóvel/tablet no browser.
 * Desktop, Electron e a app nativa devem ir directo para a web/app.
 */
export function shouldAttemptNativeAppOpen(userAgent: string, isNative: boolean): boolean {
  if (isNative) return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

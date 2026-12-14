/** URLs canónicas do portal de cobranças (substitui o legado `/pagamentos`). */

export type ChargeLinkKind = "fee" | "activity" | "transport" | "meal" | "event" | "enrollment";

export const APP_WEB_ORIGIN = "https://www.edukamba.com";

export function chargePortalPath(kind: ChargeLinkKind): string {
  switch (kind) {
    case "fee":
      return "/propinas";
    case "activity":
      return "/extracurriculares?tab=cobrancas";
    case "transport":
      return "/transportes?tab=cobrancas";
    case "meal":
      return "/refeicoes?tab=cobrancas";
    case "event":
      return "/eventos?tab=cobrancas";
    case "enrollment":
      return "/financeiro/cobrancas?origem=matriculas";
    default:
      return "/financeiro/cobrancas";
  }
}

export function chargePortalAbsoluteUrl(kind: ChargeLinkKind): string {
  return `${APP_WEB_ORIGIN}${chargePortalPath(kind)}`;
}

/** Reescreve paths legados `/pagamentos` (deep links, emails antigos). */
export function rewriteLegacyPagamentosPath(path: string): string {
  if (!path) return path;
  const [pathname, query = ""] = path.split("?");
  const q = query ? `?${query}` : "";
  if (pathname === "/pagamentos" || pathname === "/pagamentos/") {
    return `/propinas${q}`;
  }
  if (pathname === "/eventos" && /(?:^|&)tab=pagamentos(?:&|$)/.test(query)) {
    const nextQ = query
      .split("&")
      .map((p) => (p === "tab=pagamentos" ? "tab=cobrancas" : p))
      .join("&");
    return `/eventos?${nextQ}`;
  }
  return path;
}

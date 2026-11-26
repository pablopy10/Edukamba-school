/** Base pública da app (produção). Em browser usa sempre o origin actual. */
const DEFAULT_PUBLIC_APP_ORIGIN = "https://www.edukamba.com";

/**
 * Origem pública para links de consulta de faturas (QR Code).
 * Prioridade: window.location.origin → VITE_PUBLIC_APP_URL → edukamba.com
 */
export function getPublicAppOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, "");
  }
  const fromEnv =
    typeof import.meta !== "undefined"
      ? String((import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_PUBLIC_APP_URL || "").trim()
      : "";
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  return DEFAULT_PUBLIC_APP_ORIGIN;
}

/**
 * URL estável que o QR Code das faturas deve codificar.
 * Ao ser lido no telemóvel, abre a fatura no browser (PDF público ou vista HTML).
 */
export function buildInvoicePublicViewUrl(invoiceId: string, origin?: string): string {
  const id = (invoiceId || "").trim();
  if (!id) return getPublicAppOrigin();
  const base = (origin || getPublicAppOrigin()).replace(/\/+$/, "");
  return `${base}/fatura/${encodeURIComponent(id)}`;
}

import QRCode from "qrcode";
import { formatMoneyDecimal } from "../crypto/agtCrypto";
import { overlayAgtLogoOnQrDataUrl } from "./overlayAgtLogoOnQr";

export interface AgtQrParams {
  nifEmissor: string;
  nifCliente: string;
  pais: string;
  tipoDoc: string;
  estado: "N" | "A" | string;
  data: string;
  numDoc: string;
  hash4Chars: string;
  totalLiquido: number | string;
  totalIva: number | string;
  totalDocumento: number | string;
  /**
   * - 'structured' (default): A:*B:*…* — fiável em PDF/impressão
   * - 'url': Quiosque AGT (FE v2.0)
   */
  format?: "structured" | "url";
}

export function buildAgtQrUrl(params: { nifEmissor: string; numDoc: string }): string {
  const nifEmissor = (params.nifEmissor || "5000000000").trim();
  const numDoc = (params.numDoc || "").trim();
  return `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${encodeURIComponent(nifEmissor)}&document=${encodeURIComponent(numDoc)}`;
}

function normalizeDateYYYYMMDD(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 8) return digits.slice(0, 8);
  return raw.trim();
}

/**
 * Payload do QR AGT.
 * Default = structured (o que já funcionava nas faturas).
 */
export function buildAgtQrPayload(params: AgtQrParams & Record<string, unknown>): string {
  const nifEm = String(params.nifEmissor || params.schoolNif || "").trim();
  const nDoc = String(params.numDoc || params.documentNumber || "").trim();

  if (params.format === "url") {
    return buildAgtQrUrl({ nifEmissor: nifEm, numDoc: nDoc });
  }

  const nifCliente = String(params.nifCliente || params.customerNif || "999999999").trim() || "999999999";
  const pais = String(params.pais || "AO").trim().toUpperCase() || "AO";
  const tipoDoc = String(params.tipoDoc || params.docType || "").trim().toUpperCase();
  const estado = String(params.estado || params.status || "N").trim().toUpperCase() || "N";
  const rawDate = String(params.data || params.invoiceDate || new Date().toISOString().slice(0, 10));
  const data = normalizeDateYYYYMMDD(rawDate);
  const hash4 = String(params.hash4Chars || params.hashControl || "0000").trim() || "0000";
  const totDoc = Number(params.totalDocumento ?? params.grossTotal ?? 0);
  const totLiq = Number(params.totalLiquido ?? params.subtotalNet ?? totDoc);
  const totIva = Number(params.totalIva ?? params.taxPayable ?? 0);

  return `A:${nifEm}*B:${nifCliente}*C:${pais}*D:${tipoDoc}*E:${estado}*F:${data}*G:${nDoc}*H:${hash4}*I1:${formatMoneyDecimal(totLiq)}*I2:${formatMoneyDecimal(totIva)}*I3:${formatMoneyDecimal(totDoc)}`;
}

export function parseAgtQrPayload(payload: string): Partial<AgtQrParams> {
  if (!payload) return {};

  if (payload.includes("quiosqueagt.minfin.gov.ao") || payload.includes("consultar-fe")) {
    try {
      const url = new URL(payload);
      return {
        nifEmissor: url.searchParams.get("emissor") || undefined,
        numDoc: url.searchParams.get("document") || undefined,
        pais: "AO",
      };
    } catch {
      /* fallback estruturado */
    }
  }

  const parts = payload.split("*");
  const result: Record<string, string> = {};
  for (const part of parts) {
    const colonIdx = part.indexOf(":");
    if (colonIdx > 0) {
      result[part.slice(0, colonIdx)] = part.slice(colonIdx + 1);
    }
  }

  return {
    nifEmissor: result["A"],
    nifCliente: result["B"],
    pais: result["C"],
    tipoDoc: result["D"],
    estado: result["E"],
    data: result["F"],
    numDoc: result["G"],
    hash4Chars: result["H"],
    totalLiquido: result["I1"] ? parseFloat(result["I1"]) : undefined,
    totalIva: result["I2"] ? parseFloat(result["I2"]) : undefined,
    totalDocumento: result["I3"] ? parseFloat(result["I3"]) : undefined,
  };
}

/**
 * Gera PNG DataURL do QR. Sempre devolve um QR válido.
 * Com logo AGT no centro quando possível; se o overlay falhar, devolve o QR sem logo.
 */
export async function generateAgtQrDataUrl(
  payload: string,
  options?: {
    width?: number;
    margin?: number;
    errorCorrectionLevel?: "L" | "M" | "Q" | "H";
    version?: number;
    withAgtLogo?: boolean;
  },
): Promise<string> {
  const text = (payload || "").trim();
  if (!text) {
    throw new Error("Payload do QR Code vazio.");
  }

  const width = options?.width ?? 512;
  const withLogo = options?.withAgtLogo !== false;
  const margin = options?.margin ?? 2;
  // Com logo: H (30%). Sem logo: M (como antes).
  const ecc = options?.errorCorrectionLevel ?? (withLogo ? "H" : "M");

  // Nunca forçar Version 4 — deixa o qrcode escolher a versão necessária.
  const qrOpts: QRCode.QRCodeToDataURLOptions = {
    errorCorrectionLevel: ecc,
    width,
    margin,
    color: { dark: "#000000", light: "#ffffff" },
  };
  if (options?.version != null) {
    qrOpts.version = options.version;
  }

  let qrDataUrl: string;
  try {
    qrDataUrl = await QRCode.toDataURL(text, qrOpts);
  } catch {
    // Fallback máximo: ECC M + versão automática
    qrDataUrl = await QRCode.toDataURL(text, {
      errorCorrectionLevel: "M",
      width,
      margin,
      color: { dark: "#000000", light: "#ffffff" },
    });
  }

  if (!withLogo) return qrDataUrl;

  try {
    const withLogoUrl = await Promise.race([
      overlayAgtLogoOnQrDataUrl(qrDataUrl, { width, logoAreaRatio: 0.16 }),
      new Promise<string>((resolve) => {
        setTimeout(() => resolve(qrDataUrl), 2000);
      }),
    ]);
    return withLogoUrl || qrDataUrl;
  } catch {
    return qrDataUrl;
  }
}

import { buildAgtQrUrl, generateAgtQrDataUrl } from "../qr/agtQrCode";

/**
 * QR Code AGT FE v2.0 — URL oficial Quiosque.
 * Spec: Model 2, Version 4 (33×33), ECC M/H, UTF-8, PNG 350×350, logo AGT <20%.
 */
export function buildAgtFeV2QrUrl(nifEmissor: string, documentNo: string): string {
  return buildAgtQrUrl({ nifEmissor, numDoc: documentNo });
}

export async function generateAgtFeV2QrPngDataUrl(
  nifEmissor: string,
  documentNo: string,
  options?: { width?: number },
): Promise<string> {
  const payload = buildAgtFeV2QrUrl(nifEmissor, documentNo);
  return generateAgtQrDataUrl(payload, {
    width: options?.width ?? 350,
    withAgtLogo: true,
    errorCorrectionLevel: "H",
    version: 4,
    margin: 2,
  });
}

/** Rodapé legal FE v2: hash_control (4 chars) + n.º certificação Edukamba */
export function buildAgtFeV2CertificationFooter(
  hashControl4: string,
  softwareValidationNumber: string,
  productVersion = "1.0.0",
): string {
  const hc = (hashControl4 || "0000").slice(0, 4);
  const cert = softwareValidationNumber?.trim() || "0";
  return `${hc} - Processado por programa validado n.º ${cert} Edukamba v${productVersion}`;
}

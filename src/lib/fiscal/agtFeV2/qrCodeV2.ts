import QRCode from "qrcode";
import { buildAgtQrUrl } from "../qr/agtQrCode";

/**
 * QR Code AGT FE v2.0 — URL oficial Quiosque.
 * Spec: Model 2, Version 4 (33×33), ECC M (15%), UTF-8, PNG 350×350.
 * Reservar centro <20% para logótipo AGT (quiet zone visual via margin).
 */
export function buildAgtFeV2QrUrl(nifEmissor: string, documentNo: string): string {
  return buildAgtQrUrl({ nifEmissor, numDoc: documentNo });
}

export async function generateAgtFeV2QrPngDataUrl(
  nifEmissor: string,
  documentNo: string,
  options?: { width?: number; /** DataURL/PNG do logo AGT (centro, <20% área) */ logoDataUrl?: string },
): Promise<string> {
  const payload = buildAgtFeV2QrUrl(nifEmissor, documentNo);
  const width = options?.width ?? 350;

  // Versão 4 ≈ 33 módulos; ECC M (15%) permite overlay logo <20%.
  const qrDataUrl = await QRCode.toDataURL(payload, {
    errorCorrectionLevel: "M",
    version: 4,
    width,
    margin: 2,
    color: { dark: "#000000", light: "#ffffff" },
  });

  if (!options?.logoDataUrl || typeof document === "undefined") {
    return qrDataUrl;
  }

  // Overlay opcional do logo AGT no centro (<20% da área → lado ≈ 0.44 * width)
  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = width;
    const ctx = canvas.getContext("2d");
    if (!ctx) return qrDataUrl;

    await new Promise<void>((resolve, reject) => {
      const qrImg = new Image();
      qrImg.onload = () => {
        ctx.drawImage(qrImg, 0, 0, width, width);
        const logo = new Image();
        logo.onload = () => {
          const logoSide = Math.floor(width * 0.4); // área ≈ 16% < 20%
          const x = Math.floor((width - logoSide) / 2);
          const y = Math.floor((width - logoSide) / 2);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(x - 2, y - 2, logoSide + 4, logoSide + 4);
          ctx.drawImage(logo, x, y, logoSide, logoSide);
          resolve();
        };
        logo.onerror = () => resolve();
        logo.src = options.logoDataUrl!;
      };
      qrImg.onerror = () => reject(new Error("QR image load failed"));
      qrImg.src = qrDataUrl;
    });

    return canvas.toDataURL("image/png");
  } catch {
    return qrDataUrl;
  }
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

import { AGT_LOGO_QR_DATA_URL } from "./agtLogoDataUrl";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${src.slice(0, 48)}…`));
    img.src = src;
  });
}

/**
 * Sobreposição do logótipo oficial AGT no centro do QR.
 * Área do logo ~16% (<20% exigido FE v2.0). Requer ECC M ou superior.
 */
export async function overlayAgtLogoOnQrDataUrl(
  qrDataUrl: string,
  options?: { width?: number; logoAreaRatio?: number },
): Promise<string> {
  if (typeof document === "undefined") {
    // Ambiente sem DOM (Node puro): devolve QR sem overlay
    return qrDataUrl;
  }
  // jsdom sem canvas nativo — evita ruído "Not implemented: getContext"
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) {
    return qrDataUrl;
  }

  const width = options?.width ?? 350;
  // lado ≈ sqrt(0.16) * width ≈ 0.4 * width → área ~16%
  const logoAreaRatio = options?.logoAreaRatio ?? 0.16;
  const logoSide = Math.max(48, Math.floor(width * Math.sqrt(logoAreaRatio)));

  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = width;
    const ctx = canvas.getContext("2d");
    if (!ctx) return qrDataUrl;

    const qrImg = await loadImage(qrDataUrl);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, width);
    ctx.drawImage(qrImg, 0, 0, width, width);

    const logoImg = await loadImage(AGT_LOGO_QR_DATA_URL);
    const aspect = logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight);
    let drawW = logoSide;
    let drawH = Math.round(logoSide / aspect);
    if (drawH > logoSide) {
      drawH = logoSide;
      drawW = Math.round(logoSide * aspect);
    }
    // Pad branco sob o logo (ilha central)
    const pad = Math.max(4, Math.round(width * 0.012));
    const x = Math.floor((width - drawW) / 2);
    const y = Math.floor((width - drawH) / 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x - pad, y - pad, drawW + pad * 2, drawH + pad * 2);
    ctx.drawImage(logoImg, x, y, drawW, drawH);

    return canvas.toDataURL("image/png");
  } catch {
    // jsdom / ambientes sem canvas real: devolve QR sem overlay
    return qrDataUrl;
  }
}

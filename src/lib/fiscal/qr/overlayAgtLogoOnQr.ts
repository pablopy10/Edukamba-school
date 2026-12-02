import { AGT_LOGO_QR_DATA_URL } from "./agtLogoDataUrl";

function loadHtmlImage(src: string, timeoutMs = 2000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = window.setTimeout(() => {
      reject(new Error("timeout a carregar imagem QR/logo"));
    }, timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("erro a carregar imagem QR/logo"));
    };
    img.src = src;
  });
}

/**
 * Sobreposição do logótipo oficial AGT no centro do QR (~16% área).
 * Em qualquer falha devolve o QR original intacto.
 */
export async function overlayAgtLogoOnQrDataUrl(
  qrDataUrl: string,
  options?: { width?: number; logoAreaRatio?: number },
): Promise<string> {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return qrDataUrl;
  }
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) {
    return qrDataUrl;
  }

  const width = options?.width ?? 512;
  const logoAreaRatio = options?.logoAreaRatio ?? 0.16;
  const logoSide = Math.max(56, Math.floor(width * Math.sqrt(logoAreaRatio)));

  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = width;
    const ctx = canvas.getContext("2d");
    if (!ctx) return qrDataUrl;

    const qrImg = await loadHtmlImage(qrDataUrl);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, width);
    ctx.drawImage(qrImg, 0, 0, width, width);

    const logoImg = await loadHtmlImage(AGT_LOGO_QR_DATA_URL);
    const aspect = (logoImg.naturalWidth || 320) / Math.max(1, logoImg.naturalHeight || 160);
    let drawW = logoSide;
    let drawH = Math.round(logoSide / aspect);
    if (drawH > logoSide * 0.55) {
      // logo AGT é largo: limitar altura e recalcular largura
      drawH = Math.round(logoSide * 0.5);
      drawW = Math.round(drawH * aspect);
      if (drawW > width * 0.42) {
        drawW = Math.round(width * 0.42);
        drawH = Math.round(drawW / aspect);
      }
    }

    const pad = Math.max(6, Math.round(width * 0.014));
    const x = Math.floor((width - drawW) / 2);
    const y = Math.floor((width - drawH) / 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x - pad, y - pad, drawW + pad * 2, drawH + pad * 2);
    ctx.drawImage(logoImg, x, y, drawW, drawH);

    const out = canvas.toDataURL("image/png");
    return out?.startsWith("data:image/png") ? out : qrDataUrl;
  } catch {
    return qrDataUrl;
  }
}

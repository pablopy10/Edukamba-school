import { jsPDF } from "jspdf";

/** PDF térmico 80mm (ticket POS) para FR/FT/RC/RE. */
export type ThermalPdfLine = {
  description: string;
  qty: number;
  unitPrice: number;
  total: number;
};

export type ThermalPdfInput = {
  schoolName: string;
  schoolNif?: string | null;
  documentNumber: string;
  docType?: string;
  invoiceDateYYYYMMDD: string;
  clienteNome: string;
  clienteNif: string;
  lines: ThermalPdfLine[];
  grossTotal: number;
  taxPayable?: number;
  paymentMethod?: string | null;
  hashControl?: string | null;
  qrDataUrl?: string | null;
  certificationFooter?: string | null;
  /** 58 or 80 mm roll width */
  widthMm?: 58 | 80;
};

function fmtAOA(n: number) {
  return new Intl.NumberFormat("pt-PT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n || 0);
}

export function buildThermalReceiptPdf(opts: ThermalPdfInput): jsPDF {
  const width = opts.widthMm === 58 ? 58 : 80;
  const margin = 3;
  const contentW = width - margin * 2;
  // Estimate height: header + lines + footer
  const lineH = 4;
  const estimatedH = Math.max(
    120,
    55 + opts.lines.length * lineH * 2 + (opts.qrDataUrl ? 40 : 10) + 30,
  );

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [width, estimatedH],
  });

  let y = margin;
  const center = (text: string, size = 8, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.text(text, width / 2, y, { align: "center" });
    y += size * 0.45 + 1.2;
  };

  const leftRight = (left: string, right: string, size = 7) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size);
    doc.text(left, margin, y, { maxWidth: contentW * 0.62 });
    doc.text(right, width - margin, y, { align: "right" });
    y += size * 0.45 + 1.5;
  };

  const docType = (opts.docType || opts.documentNumber.split(" ")[0] || "FR").toUpperCase();
  const title =
    docType === "RE"
      ? "ESTORNO (RE)"
      : docType === "FT"
        ? "FATURA"
        : docType === "RC"
          ? "RECIBO"
          : docType === "NC"
            ? "NOTA CREDITO"
            : "FATURA/RECIBO";

  center(opts.schoolName.slice(0, 42), 9, true);
  if (opts.schoolNif) center(`NIF ${opts.schoolNif}`, 7);
  center(title, 10, true);
  center(opts.documentNumber, 8, true);
  center(opts.invoiceDateYYYYMMDD, 7);
  y += 1;
  doc.setDrawColor(180);
  doc.line(margin, y, width - margin, y);
  y += 3;

  doc.setFontSize(7);
  doc.text(`Cliente: ${opts.clienteNome.slice(0, 36)}`, margin, y);
  y += 3.5;
  doc.text(`NIF: ${opts.clienteNif}`, margin, y);
  y += 4;

  doc.setFont("helvetica", "bold");
  leftRight("Descricao", "Total");
  doc.setFont("helvetica", "normal");
  doc.setDrawColor(200);
  doc.line(margin, y - 1, width - margin, y - 1);

  for (const line of opts.lines) {
    const desc = `${line.qty}x ${line.description}`.slice(0, 40);
    leftRight(desc, fmtAOA(line.total));
  }

  y += 1;
  doc.line(margin, y, width - margin, y);
  y += 3;
  if ((opts.taxPayable || 0) > 0) {
    leftRight("IVA", fmtAOA(opts.taxPayable || 0));
  }
  doc.setFont("helvetica", "bold");
  leftRight("TOTAL", `${fmtAOA(opts.grossTotal)} AOA`, 9);
  doc.setFont("helvetica", "normal");

  if (opts.paymentMethod) {
    y += 1;
    center(`Pagamento: ${opts.paymentMethod}`, 7);
  }
  if (opts.hashControl) {
    center(`Hash: ${opts.hashControl}`, 6);
  }

  if (opts.qrDataUrl) {
    y += 2;
    const qrSize = Math.min(28, contentW * 0.55);
    doc.addImage(opts.qrDataUrl, "PNG", (width - qrSize) / 2, y, qrSize, qrSize);
    y += qrSize + 2;
  }

  if (opts.certificationFooter) {
    center(opts.certificationFooter.slice(0, 80), 5);
  }
  center("Processado por programa certificado", 5);
  center("AGT FE/496/AGT/2026", 5);

  return doc;
}

export function downloadThermalReceiptPdf(opts: ThermalPdfInput, filename?: string) {
  const doc = buildThermalReceiptPdf(opts);
  const name =
    filename ||
    `${(opts.documentNumber || "ticket").replace(/[^\w./-]+/g, "_")}_80mm.pdf`;
  doc.save(name);
}

import { jsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { buildInvoicePdf, fetchLogoAsDataUrl, type FiscalInvoicePdfInput } from "./invoicePdf";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0) + " Kz";

export type BalcaoPreviewLine = {
  description: string;
  amount: number;
  studentName?: string | null;
};

/**
 * PDF de pré-visualização do balcão — não cria pagamento nem documento fiscal.
 * Mostra só no separador já aberto (nunca faz download).
 * `previewWindow` deve ser aberto no clique do utilizador (antes de awaits).
 */
export async function downloadBalcaoDraftInvoicePdf(opts: {
  schoolId: string;
  lines: BalcaoPreviewLine[];
  paymentMethod?: string | null;
  customerName?: string | null;
  customerNif?: string | null;
  guardianName?: string | null;
  /** Separador aberto de forma síncrona no clique — evita bloqueio de pop-up e download. */
  previewWindow: Window;
}): Promise<void> {
  const lines = (opts.lines || []).filter((l) => Number(l.amount) > 0 || (l.description || "").trim());
  if (!lines.length) throw new Error("Seleccione pelo menos um lançamento.");

  const gross = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  const dateStr = `${yyyy}-${mm}-${dd}`;
  const pad = (n: number) => String(n).padStart(2, "0");
  const timeStr = `${pad(today.getHours())}:${pad(today.getMinutes())}:${pad(today.getSeconds())}`;

  const { data: school } = await supabase
    .from("schools")
    .select("name, nif, address, logo_url")
    .eq("id", opts.schoolId)
    .maybeSingle();

  let logoDataUrl: string | null = null;
  try {
    logoDataUrl = await fetchLogoAsDataUrl(school?.logo_url ?? null);
  } catch {
    logoDataUrl = null;
  }

  const contactLines: string[] = [];

  const studentNames = [...new Set(lines.map((l) => l.studentName?.trim()).filter(Boolean))] as string[];
  const studentLabel = studentNames.length ? studentNames.join(", ") : "—";

  const lineItems = lines.map((l, idx) => {
    const val = Number(l.amount) || 0;
    const money = fmtAOA(val);
    const desc = (l.description || "Serviço").trim();
    const withStudent =
      l.studentName?.trim() && studentNames.length > 1 ? `${desc} (${l.studentName.trim()})` : desc;
    return {
      lineNumber: idx + 1,
      description: withStudent,
      quantity: 1,
      unitPriceFmt: money,
      totalAmountFmt: money,
      totalNetFmt: money,
      taxPercentage: 0,
      exemptionCode: "M11",
      exemptionReason: "Isenção no domínio da educação",
      taxLabel: "Isento (M11)",
    };
  });

  const clienteNome = (opts.customerName || opts.guardianName || "Consumidor Final").trim() || "Consumidor Final";
  const clienteNif = (opts.customerNif || "999999999").trim() || "999999999";

  const payload: FiscalInvoicePdfInput = {
    schoolName: school?.name?.trim() || "Escola",
    schoolNif: school?.nif?.trim() || null,
    schoolAddress: (school as { address?: string | null } | null)?.address?.trim() || "Luanda, Angola",
    schoolContactLines: contactLines,
    logoDataUrl,
    documentNumber: "FR RASCUNHO",
    invoiceDateYYYYMMDD: dateStr,
    issuedAtTime: timeStr,
    systemEntryTimestamp: `${dateStr} ${timeStr}`,
    copyType: "RASCUNHO — NÃO É DOCUMENTO FISCAL",
    clienteNome,
    clienteNif,
    clienteAddress: "Luanda, Angola",
    encarregadoNome: opts.guardianName?.trim() || clienteNome,
    studentName: studentLabel,
    studentClassroom: null,
    academicYearLabel: null,
    lineItems,
    grossTotalFmt: fmtAOA(gross),
    subtotalFmt: fmtAOA(gross),
    ivaFmt: fmtAOA(0),
    taxSummary: [{ label: "Isento (M11)", base: fmtAOA(gross), iva: fmtAOA(0) }],
    exemptionCode: "M11",
    exemptionReason: "Isenção no domínio da educação",
    documentHashFootnote: null,
    digitalSignatureSha1: null,
    isCancelled: false,
    docType: "FR",
    qrCodeDataUrl: null,
    qrCodePayload: null,
    hashControl: "----",
    certificationNumber: null,
    softwareVersion: "1.0.0",
  };

  const doc = buildInvoicePdf(payload);
  stampDraftWatermark(doc);

  // Forçar MIME application/pdf — evita download automático em alguns browsers
  const raw = doc.output("blob");
  const blob = new Blob([raw], { type: "application/pdf" });
  const blobUrl = URL.createObjectURL(blob);
  try {
    const w = opts.previewWindow;
    w.document.open();
    w.document.write(`<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="utf-8" />
  <title>Rascunho — não fiscal</title>
  <style>
    html, body { margin: 0; height: 100%; background: #525659; }
    iframe { border: 0; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <iframe src="${blobUrl}" title="Rascunho de fatura"></iframe>
</body>
</html>`);
    w.document.close();
    w.focus();
  } catch {
    try {
      opts.previewWindow.close();
    } catch {
      /* ignore */
    }
    URL.revokeObjectURL(blobUrl);
    throw new Error("Não foi possível mostrar o rascunho no separador.");
  }
  // Manter o blob enquanto o separador estiver a visualizar
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 120_000);
}

function stampDraftWatermark(doc: jsPDF): void {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const cx = pageW / 2;
  const cy = pageH / 2;
  const d = doc as jsPDF & {
    GState?: new (p: { opacity: number }) => { opacity: number };
    setGState?: (g: { opacity: number }) => void;
    saveGraphicsState?: () => void;
    restoreGraphicsState?: () => void;
  };

  d.saveGraphicsState?.();
  try {
    if (d.GState && d.setGState) d.setGState(new d.GState({ opacity: 0.16 }));
  } catch {
    /* fallback: cor mais clara */
  }

  doc.setTextColor(185, 95, 95);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(26);
  doc.text("RASCUNHO — NÃO FISCAL", cx, cy, {
    align: "center",
    angle: 32,
    baseline: "middle",
  });
  doc.setFontSize(9);
  doc.text("Pré-visualização do balcão · não assinado · sem valor legal", cx, cy + 10, {
    align: "center",
    angle: 32,
    baseline: "middle",
  });

  try {
    if (d.GState && d.setGState) d.setGState(new d.GState({ opacity: 1 }));
  } catch {
    /* ignore */
  }
  d.restoreGraphicsState?.();
  doc.setTextColor(0);
}

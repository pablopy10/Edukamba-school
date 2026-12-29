import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { buildInvoicePdf, resolveFiscalInvoicePdfInput } from "./invoicePdf";
import { buildInvoicePublicViewUrl } from "./qr/invoicePublicUrl";
import { isMobileAppExperience } from "@/lib/nativeApp";
import { buildProformaInvoicePdf, type ProformaInvoicePdfInput } from "./proformaInvoicePdf";
import { downloadThermalReceiptPdf } from "./thermalPdf";
import { generateAgtQrDataUrl } from "./qr/agtQrCode";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0) + " Kz";

/** Gera o PDF FACTURA‑RECIBO a partir da linha `invoices` já carregada (RLS aplica‑se só na lectura inicial). */
export async function downloadFiscalInvoicePdfFromInvoice(invoice: Tables<"invoices">): Promise<void> {
  const payload = await resolveFiscalInvoicePdfInput(invoice, fmtAOA);
  const doc = buildInvoicePdf(payload);
  const base = invoice.document_number?.trim()?.replace(/\s+/g, "_") || invoice.id.slice(0, 8);
  doc.save(`${base}.pdf`);
}

/** Ticket térmico 80mm a partir do id da fatura. */
export async function downloadThermalInvoicePdfById(invoiceId: string, widthMm: 58 | 80 = 80): Promise<void> {
  const id = invoiceId?.trim();
  if (!id) throw new Error("Identificador de fatura inválido.");
  const { data: inv, error } = await supabase.from("invoices").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!inv) throw new Error("Fatura não encontrada ou sem permissão.");

  let schoolName = "Escola";
  let schoolNif: string | null = null;
  if (inv.school_id) {
    const { data: school } = await supabase.from("schools").select("name, nif").eq("id", inv.school_id).maybeSingle();
    if (school?.name) schoolName = school.name;
    schoolNif = school?.nif ?? null;
  }

  let qrDataUrl: string | null = null;
  try {
    if (inv.qr_code_payload) qrDataUrl = await generateAgtQrDataUrl(inv.qr_code_payload);
  } catch {
    /* ignore */
  }

  const gross = Number(inv.gross_total) || 0;
  downloadThermalReceiptPdf({
    schoolName,
    schoolNif,
    documentNumber: inv.document_number || id.slice(0, 8),
    docType: inv.doc_type || undefined,
    invoiceDateYYYYMMDD: inv.invoice_date || new Date().toISOString().slice(0, 10),
    clienteNome: inv.cliente_nome || "Consumidor Final",
    clienteNif: inv.cliente_nif || "999999999",
    lines: [
      {
        description: inv.line_description || "Serviços escolares",
        qty: 1,
        unitPrice: gross,
        total: gross,
      },
    ],
    grossTotal: gross,
    taxPayable: Number(inv.tax_payable) || 0,
    paymentMethod: inv.payment_method,
    hashControl: inv.hash_control,
    qrDataUrl,
    widthMm,
  });
}

/** Carrega `invoices` pelo id e transfere o PDF. */
export async function downloadFiscalInvoicePdfById(invoiceId: string): Promise<void> {
  const id = invoiceId?.trim();
  if (!id) throw new Error("Identificador de fatura inválido.");
  const { data: inv, error } = await supabase.from("invoices").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!inv) throw new Error("Fatura não encontrada ou sem permissão.");
  await downloadFiscalInvoicePdfFromInvoice(inv as Tables<"invoices">);
}

export function shouldOpenInvoiceInAppView(): boolean {
  if (typeof window === "undefined") return false;
  return isMobileAppExperience() || window.innerWidth < 768;
}

export function guardianInvoiceViewPath(invoiceId: string, backPath?: string): string {
  const id = invoiceId.trim();
  const back = (backPath || `${window.location.pathname}${window.location.search}` || "/propinas").trim();
  const params = new URLSearchParams();
  if (back.startsWith("/")) params.set("voltar", back);
  const query = params.toString();
  return `/fatura/${encodeURIComponent(id)}${query ? `?${query}` : ""}`;
}

/**
 * Encarregado: no telemóvel abre a fatura formatada na app, com Voltar.
 * No computador tenta o PDF e, se falhar, abre a vista pública.
 */
export async function openFiscalInvoiceForGuardian(invoiceId: string): Promise<void> {
  const id = invoiceId?.trim();
  if (!id) throw new Error("Identificador de fatura inválido.");
  if (shouldOpenInvoiceInAppView()) {
    window.location.assign(guardianInvoiceViewPath(id));
    return;
  }
  try {
    await openFiscalInvoicePdfInNewTab(id);
  } catch {
    window.location.assign(buildInvoicePublicViewUrl(id));
  }
}

/** Carrega `invoices` pelo id e abre o PDF num novo separador do navegador. */
export async function openFiscalInvoicePdfInNewTab(invoiceId: string): Promise<void> {
  const id = invoiceId?.trim();
  if (!id) throw new Error("Identificador de fatura inválido.");
  const { data: inv, error } = await supabase.from("invoices").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!inv) throw new Error("Fatura não encontrada ou sem permissão.");

  const payload = await resolveFiscalInvoicePdfInput(inv as Tables<"invoices">, fmtAOA);
  const doc = buildInvoicePdf(payload);
  const blob = doc.output("blob");
  const blobUrl = URL.createObjectURL(blob);
  window.open(blobUrl, "_blank", "noopener,noreferrer");
}

/**
 * Gera PDF combinado: FT (página 1) + PP original (página 2).
 * Usado quando a FT foi convertida a partir de uma PP.
 */
export async function downloadConvertedInvoiceWithProforma(
  invoiceId: string,
  proformaInput: ProformaInvoicePdfInput,
): Promise<void> {
  const id = invoiceId?.trim();
  if (!id) throw new Error("Identificador de fatura inválido.");
  const { data: inv, error } = await supabase.from("invoices").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!inv) throw new Error("Fatura não encontrada ou sem permissão.");

  // Gera FT — usa os itens da PP original para manter P. Unitário como foi escrito
  const payload = await resolveFiscalInvoicePdfInput(inv as Tables<"invoices">, fmtAOA);
  // Sobrescreve lineItems com os da PP (preserva o P. Unitário original)
  payload.lineItems = proformaInput.lineItems.map((it) => ({
    description: it.description,
    quantity: it.quantity,
    unitPriceFmt: it.unitPriceFmt,
    totalAmountFmt: it.totalAmountFmt,
    taxLabel: it.taxLabel,
  }));
  const ftDoc = buildInvoicePdf(payload);

  // Gera PP
  const ppDoc = buildProformaInvoicePdf(proformaInput);

  // Merge com pdf-lib: FT (pág 1) + PP (pág 2)
  const { PDFDocument } = await import("pdf-lib");

  const ftBytes = ftDoc.output("arraybuffer");
  const ppBytes = ppDoc.output("arraybuffer");

  const mergedPdf = await PDFDocument.create();
  const ftPdfDoc = await PDFDocument.load(ftBytes);
  const ppPdfDoc = await PDFDocument.load(ppBytes);

  const ftPagesCopied = await mergedPdf.copyPages(ftPdfDoc, ftPdfDoc.getPageIndices());
  ftPagesCopied.forEach((page) => mergedPdf.addPage(page));

  const ppPagesCopied = await mergedPdf.copyPages(ppPdfDoc, ppPdfDoc.getPageIndices());
  ppPagesCopied.forEach((page) => mergedPdf.addPage(page));

  const mergedBytes = await mergedPdf.save();
  const blob = new Blob([mergedBytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const base = inv.document_number?.trim()?.replace(/\s+/g, "_") || inv.id.slice(0, 8);
  a.download = `${base}_com_proforma.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

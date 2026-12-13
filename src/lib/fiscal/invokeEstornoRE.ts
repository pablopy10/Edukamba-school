import { supabase } from "@/integrations/supabase/client";
import {
  invokeIssueFiscalDocument,
  type IssueFiscalDocumentResult,
} from "@/lib/fiscal/invokeIssueFiscalDocument";

/**
 * Emite documento RE (estorno FE v2) referenciando a fatura original.
 * Preferido após comunicação AGT em vez de cancelamento directo (estado A).
 */
export async function invokeEstornoRE(
  originalInvoiceId: string,
  reason: string,
): Promise<IssueFiscalDocumentResult> {
  const id = originalInvoiceId?.trim();
  const creditReason = reason?.trim();
  if (!id) return { ok: false, error: "Fatura original inválida.", message: "Fatura original inválida." };
  if (!creditReason || creditReason.length < 6) {
    return {
      ok: false,
      error: "Motivo do estorno obrigatório (mín. 6 caracteres).",
      message: "Motivo do estorno obrigatório (mín. 6 caracteres).",
    };
  }

  const { data: inv, error } = await supabase
    .from("invoices")
    .select(
      "id, school_id, payment_id, student_id, parent_profile_id, enrollment_fee_id, document_number, doc_type, gross_total, net_total, tax_payable, cliente_nome, cliente_nif, line_description, exemption_code, exemption_reason, invoice_status, credit_status, agt_sync_status, agt_request_id",
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !inv) {
    return { ok: false, error: error?.message || "Documento não encontrado.", message: error?.message };
  }

  if (String(inv.credit_status || "NONE").toUpperCase() === "FULLY_CREDITED") {
    return { ok: false, error: "Documento já rectificado/estornado.", message: "Documento já rectificado/estornado." };
  }

  if (String(inv.invoice_status || "").toUpperCase() === "A") {
    return { ok: false, error: "Documento já anulado.", message: "Documento já anulado." };
  }

  const amount = Number(inv.gross_total) || 0;
  const today = new Date().toISOString().slice(0, 10);

  return invokeIssueFiscalDocument({
    school_id: inv.school_id,
    doc_type: "RE",
    payment_id: inv.payment_id,
    student_id: inv.student_id,
    parent_profile_id: inv.parent_profile_id,
    enrollment_fee_id: inv.enrollment_fee_id,
    cliente_nome: inv.cliente_nome || "Consumidor Final",
    cliente_nif: inv.cliente_nif || "999999999",
    gross_total: amount,
    net_total: Number(inv.net_total) || amount,
    tax_payable: Number(inv.tax_payable) || 0,
    line_description: `Estorno de ${inv.document_number}: ${creditReason}`,
    invoice_date: today,
    original_invoice_id: inv.id,
    credit_reason: creditReason,
    settlement_amount: amount,
    exemption_code: inv.exemption_code || "M11",
    exemption_reason: inv.exemption_reason || "Isenção no domínio da educação",
  });
}

/** True when document was submitted to AGT FE and must not be cancelled with status A alone. */
export function requiresNcOrReInsteadOfCancel(invoice: {
  agt_sync_status?: string | null;
  agt_submission_status?: string | null;
  agt_request_id?: string | null;
  invoice_status?: string | null;
}): boolean {
  const status = String(invoice.agt_sync_status || invoice.agt_submission_status || "").toUpperCase();
  if (
    status === "SUBMITTED" ||
    status === "SUBMITTED_PENDING" ||
    status === "VALIDATED" ||
    status === "VALIDATED_PENALTY" ||
    status === "ACCEPTED" ||
    status === "REGISTERED"
  ) {
    return true;
  }
  if (invoice.agt_request_id) return true;
  return false;
}

import { supabase } from "@/integrations/supabase/client";
import { invokeIssueFiscalDocument } from "@/lib/fiscal/invokeIssueFiscalDocument";
import { BillingEngineService } from "@/lib/fiscal/services/billingEngineService";
import { submitInvoiceToAgtFe } from "@/lib/fiscal/feSubmitGate";
import { invokeEstornoRE } from "@/lib/fiscal/invokeEstornoRE";
import { invokeCreditNote } from "@/lib/fiscal/invokeCreditNote";
import {
  findLatestAdvanceInvoiceForStudent,
  postStudentCredit,
} from "@/lib/fiscal/studentCreditService";

export type BillingLedgerTender = {
  method: "numerario" | "tpa" | "transferencia" | "multicaixa" | "outro";
  amount: number;
};

export type CheckoutBillingResult = {
  ok: boolean;
  message?: string;
  paymentId?: string;
  invoiceId?: string;
  documentNumber?: string;
  mode?: "FR" | "FT" | "RC";
};

type CheckoutRpc = {
  ok?: boolean;
  payment_id?: string;
  school_id?: string;
  guardian_id?: string | null;
  student_id?: string | null;
  gross_total?: number;
  mode?: string;
  item_ids?: string[];
  lines?: {
    billing_item_id: string;
    description: string;
    amount: number;
    tax_code?: string;
    tax_exemption_reason?: string;
    student_id: string;
    source_module: string;
  }[];
  error?: string;
};

/**
 * Checkout unificado: N billing_items → payment → FR/FT assinada → invoice_lines.
 */
export async function checkoutBillingItems(opts: {
  itemIds: string[];
  mode: "FR" | "FT";
  tenders?: BillingLedgerTender[];
  posTerminalId?: string | null;
  cashSessionId?: string | null;
  paymentMethod?: string;
  customerName?: string | null;
  customerNif?: string | null;
  seriesCode?: string;
  /** Abate de crédito do aluno (Kz). O FR/FT fica pelo restante a pagar. */
  creditToApply?: number;
  creditStudentId?: string | null;
}): Promise<CheckoutBillingResult & { creditApplied?: number }> {
  if (!opts.itemIds.length) return { ok: false, message: "Seleccione pelo menos um lançamento." };

  const creditRequested = Math.round(Math.max(0, Number(opts.creditToApply) || 0) * 100) / 100;

  const { data, error } = await supabase.rpc("checkout_billing_items", {
    p_item_ids: opts.itemIds,
    p_mode: opts.mode,
    p_tenders: opts.tenders ?? [],
    p_pos_terminal_id: opts.posTerminalId ?? null,
    p_cash_session_id: opts.cashSessionId ?? null,
    p_payment_method: opts.paymentMethod ?? "Numerário",
  });

  if (error) return { ok: false, message: error.message };
  const prep = data as CheckoutRpc;
  if (!prep?.ok || !prep.payment_id || !prep.school_id) {
    return { ok: false, message: "Falha ao preparar checkout." };
  }

  const gross = Number(prep.gross_total) || 0;
  const creditApplied = Math.min(creditRequested, gross);
  const netDue = Math.round((gross - creditApplied) * 100) / 100;
  /** Documento fiscal: valor ainda a liquidar em dinheiro (0 → documento pelo serviço, liquidado a crédito). */
  const fiscalGross = netDue > 0.01 ? netDue : gross;
  const lines = prep.lines || [];
  // Separador ";" — alinhado com o parser do PDF / SAF-T (não usar "|").
  let lineDescription =
    lines
      .map((l) => {
        const ex = String(l.tax_exemption_reason || "M11").replace(/^0_/, "") || "M11";
        return `${l.description}:${Number(l.amount).toFixed(2)}:0_${ex}`;
      })
      .join("; ")
      .slice(0, 1800) || "Serviços escolares";

  let clienteNome = opts.customerName?.trim() || "";
  let clienteNif = opts.customerNif?.trim() || "";

  // Preferir encarregado; se não houver, usar o aluno da cobrança.
  if ((!clienteNome || !clienteNif) && prep.guardian_id) {
    const { data: parent } = await supabase
      .from("profiles")
      .select("full_name, tax_id")
      .eq("id", prep.guardian_id)
      .maybeSingle();
    if (!clienteNome && parent?.full_name) clienteNome = parent.full_name;
    if (!clienteNif && parent?.tax_id?.trim()) clienteNif = parent.tax_id.trim();
  }
  if ((!clienteNome || !clienteNif) && prep.student_id) {
    const { data: stud } = await supabase
      .from("students")
      .select("full_name, tax_id")
      .eq("id", prep.student_id)
      .maybeSingle();
    if (!clienteNome && stud?.full_name) clienteNome = stud.full_name;
    if (!clienteNif && stud?.tax_id?.trim()) clienteNif = stud.tax_id.trim();
  }
  if (!clienteNome) clienteNome = "Consumidor Final";
  if (!clienteNif) clienteNif = "999999999";

  const creditStudentId = opts.creditStudentId || prep.student_id || null;
  let originalFaId: string | null = null;
  let originalFaDoc: string | null = null;
  if (creditApplied > 0.01 && creditStudentId) {
    const fa = await findLatestAdvanceInvoiceForStudent(prep.school_id, creditStudentId);
    if (fa) {
      originalFaId = fa.id;
      originalFaDoc = fa.document_number;
    }
    if (originalFaDoc) {
      lineDescription = `${lineDescription} (abate crédito ref. ${originalFaDoc})`.slice(0, 1800);
    } else {
      lineDescription = `${lineDescription} (abate crédito aluno)`.slice(0, 1800);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const signed = await invokeIssueFiscalDocument({
    school_id: prep.school_id,
    doc_type: opts.mode,
    series_code: opts.seriesCode,
    payment_id: prep.payment_id,
    student_id: prep.student_id,
    parent_profile_id: prep.guardian_id,
    cliente_nome: clienteNome,
    cliente_nif: clienteNif,
    gross_total: fiscalGross,
    net_total: fiscalGross,
    tax_payable: 0,
    line_description: lineDescription,
    invoice_date: today,
    payment_method:
      creditApplied > 0.01 && netDue <= 0.01
        ? "Crédito do aluno"
        : opts.paymentMethod ?? "Numerário",
    payment_date: opts.mode === "FR" ? today : undefined,
    settlement_amount: opts.mode === "FR" ? fiscalGross : 0,
    original_invoice_id: originalFaId,
    credit_reason: originalFaDoc ? `Abate de adiantamento ${originalFaDoc}` : creditApplied > 0.01 ? "Abate de crédito do aluno" : null,
    exemption_code: "M11",
    exemption_reason: "Isenção no domínio da educação",
  });

  if (!signed.ok || !signed.invoice_id) {
    // Rollback soft: reopen items
    await supabase
      .from("billing_items")
      .update({ status: "PENDING", updated_at: new Date().toISOString() } as never)
      .in("id", opts.itemIds)
      .eq("status", "INVOICED");
    return {
      ok: false,
      message: signed.error || signed.message || "Emissão fiscal falhou.",
      paymentId: prep.payment_id,
    };
  }

  if (creditApplied > 0.01 && creditStudentId) {
    const debit = await postStudentCredit({
      schoolId: prep.school_id,
      studentId: creditStudentId,
      direction: "debit",
      amount: creditApplied,
      reason: "apply_to_invoice",
      guardianId: prep.guardian_id,
      sourceInvoiceId: originalFaId,
      appliedInvoiceId: signed.invoice_id,
      notes: signed.document_number
        ? `Abate na ${opts.mode} ${signed.document_number}`
        : `Abate de crédito: ${creditApplied.toLocaleString("pt-PT")} Kz`,
    });
    if (!debit.ok) {
      console.warn("checkoutBillingItems credit debit:", debit.error);
    } else {
      const creditNote = `Abate de crédito: ${creditApplied.toLocaleString("pt-PT")} Kz`;
      const { data: pay } = await supabase
        .from("payments")
        .select("notes, amount_paid")
        .eq("id", prep.payment_id)
        .maybeSingle();
      const prevNotes = String((pay as { notes?: string } | null)?.notes || "").trim();
      await supabase
        .from("payments")
        .update({
          notes: prevNotes ? `${prevNotes} · ${creditNote}` : creditNote,
          amount_paid: netDue > 0.01 ? netDue : Number((pay as { amount_paid?: number } | null)?.amount_paid) || gross,
        } as never)
        .eq("id", prep.payment_id);
    }
  }

  const { error: finErr } = await supabase.rpc("finalize_billing_checkout", {
    p_payment_id: prep.payment_id,
    p_invoice_id: signed.invoice_id,
    p_mode: opts.mode,
  });

  if (finErr) {
    console.warn("finalize_billing_checkout:", finErr.message);
  }

  await submitInvoiceToAgtFe({
    schoolId: prep.school_id,
    invoiceId: signed.invoice_id,
    strict: false,
  });

  return {
    ok: true,
    paymentId: prep.payment_id,
    invoiceId: signed.invoice_id,
    documentNumber: signed.document_number,
    mode: opts.mode,
    creditApplied,
  };
}

/** 1-clique: liquidar um único billing_item com FR. */
export async function payBillingItemNow(
  itemId: string,
  opts?: { method?: BillingLedgerTender["method"]; amount?: number },
): Promise<CheckoutBillingResult> {
  const { data: item, error } = await supabase
    .from("billing_items")
    .select("id, total_amount, status")
    .eq("id", itemId)
    .maybeSingle();
  if (error || !item) return { ok: false, message: error?.message || "Lançamento não encontrado." };
  if (item.status !== "PENDING") return { ok: false, message: "Lançamento não está PENDING." };

  const amount = opts?.amount ?? (Number(item.total_amount) || 0);
  return checkoutBillingItems({
    itemIds: [itemId],
    mode: "FR",
    tenders: [{ method: opts?.method ?? "numerario", amount }],
  });
}

/** Emitir FT (pagar depois) para um ou mais itens. */
export async function invoiceBillingItemsLater(
  itemIds: string[],
  opts?: { customerName?: string | null; customerNif?: string | null; paymentMethod?: string },
): Promise<CheckoutBillingResult> {
  return checkoutBillingItems({
    itemIds,
    mode: "FT",
    tenders: [],
    customerName: opts?.customerName,
    customerNif: opts?.customerNif,
    paymentMethod: opts?.paymentMethod,
  });
}

/** Liquidar FT existente com RC e marcar billing_items PAID. */
export async function settleFtWithReceipt(opts: {
  ftInvoiceId: string;
  amountPaid: number;
  paymentMethod?: string;
  schoolId: string;
  customerName?: string | null;
  customerNif?: string | null;
}): Promise<CheckoutBillingResult> {
  const rc = await BillingEngineService.issueReceipt({
    schoolId: opts.schoolId,
    originInvoiceId: opts.ftInvoiceId,
    amountPaid: opts.amountPaid,
    paymentMethod: opts.paymentMethod ?? "Numerário",
    customerName: opts.customerName,
    customerNif: opts.customerNif,
  });

  if (!rc.ok || !rc.invoiceId) {
    return { ok: false, message: rc.message || "Falha ao emitir RC." };
  }

  await supabase.rpc("settle_billing_items_with_rc", {
    p_ft_invoice_id: opts.ftInvoiceId,
    p_rc_invoice_id: rc.invoiceId,
  });

  await submitInvoiceToAgtFe({
    schoolId: opts.schoolId,
    invoiceId: rc.invoiceId,
    strict: false,
  });

  return {
    ok: true,
    invoiceId: rc.invoiceId,
    documentNumber: rc.documentNumber,
    mode: "RC",
  };
}

/** Estorno NC/RE e reabertura dos lançamentos no ledger. */
export async function creditAndReopenBilling(opts: {
  invoiceId: string;
  reason: string;
  mode: "NC" | "RE";
  partialAmount?: number;
}): Promise<{ ok: boolean; message?: string; documentNumber?: string }> {
  if (opts.mode === "RE") {
    const re = await invokeEstornoRE(opts.invoiceId, opts.reason);
    if (!re.ok) return { ok: false, message: re.message || re.error };
    await supabase.rpc("reopen_billing_items_after_credit", {
      p_original_invoice_id: opts.invoiceId,
      p_full: true,
    });
    return { ok: true, documentNumber: re.document_number };
  }

  const nc = await invokeCreditNote(opts.invoiceId, opts.reason, opts.partialAmount);
  if (!nc.ok) return { ok: false, message: nc.message };
  await supabase.rpc("reopen_billing_items_after_credit", {
    p_original_invoice_id: opts.invoiceId,
    p_full: !opts.partialAmount,
  });
  return { ok: true, documentNumber: nc.documentNumber };
}

export async function listPendingBillingItems(opts: {
  schoolId: string;
  guardianId?: string | null;
  studentId?: string | null;
  includeFuture?: boolean;
}) {
  let q = supabase
    .from("billing_items")
    .select(
      "id, school_id, student_id, guardian_id, source_module, description, reference_month, due_date, base_amount, discount_amount, fine_amount, total_amount, status, student:students(full_name)",
    )
    .eq("school_id", opts.schoolId)
    .eq("status", "PENDING")
    .order("due_date", { ascending: true });

  if (opts.guardianId) q = q.eq("guardian_id", opts.guardianId);
  if (opts.studentId) q = q.eq("student_id", opts.studentId);
  if (!opts.includeFuture) {
    // still allow future for antecipados when includeFuture=true; default show all PENDING
  }

  const { data, error } = await q.limit(500);
  if (error) throw new Error(error.message);
  return data || [];
}

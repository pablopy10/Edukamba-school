import { supabase } from "@/integrations/supabase/client";
import { invokeIssueFiscalDocument } from "@/lib/fiscal/invokeIssueFiscalDocument";
import { submitInvoiceToAgtFe } from "@/lib/fiscal/feSubmitGate";
import {
  findLatestAdvanceInvoiceForStudent,
  getStudentCreditBalance,
  postStudentCredit,
} from "@/lib/fiscal/studentCreditService";

export type ExcessMode = "change" | "advance";

export type ProcessStudentPaymentKind =
  | "fee"
  | "activity"
  | "transport"
  | "meal"
  | "event"
  | "enrollment";

export type ProcessStudentPaymentInput = {
  schoolId: string;
  studentId: string;
  userId: string;
  kind: ProcessStudentPaymentKind;
  feeId: string;
  /** Valor fixo do serviço / mensalidade devida */
  valorServico: number;
  /** Valor entregue pelo encarregado */
  valorEntregue: number;
  /** Quando valorEntregue > valorServico líquido */
  excessMode?: ExcessMode | null;
  /** Crédito do aluno a abater nesta cobrança */
  creditToApply?: number;
  /**
   * Se false, regista o pagamento sem emitir FR.
   * FA de adiantamento (excedente) continua a ser emitida quando aplicável.
   * Predefinido: true.
   */
  emitFr?: boolean;
  paymentMethod: string;
  method: string;
  notes?: string | null;
  proofUrl?: string | null;
  guardianId?: string | null;
  studentName?: string | null;
  lineDescription?: string | null;
  clienteNome?: string | null;
  clienteNif?: string | null;
};

export type ProcessStudentPaymentResult = {
  ok: boolean;
  paymentId?: string;
  frInvoiceId?: string;
  frDocumentNumber?: string;
  faInvoiceId?: string;
  faDocumentNumber?: string;
  changeReturned?: number;
  excessHandledAs?: ExcessMode | null;
  creditApplied?: number;
  creditBalanceAfter?: number;
  error?: string;
};

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function feeFk(kind: ProcessStudentPaymentKind, feeId: string) {
  return {
    student_fee_id: kind === "fee" ? feeId : null,
    activity_fee_id: kind === "activity" ? feeId : null,
    transport_fee_id: kind === "transport" ? feeId : null,
    meal_fee_id: kind === "meal" ? feeId : null,
    event_fee_id: kind === "event" ? feeId : null,
    enrollment_fee_id: kind === "enrollment" ? feeId : null,
  };
}

async function markFeePaid(kind: ProcessStudentPaymentKind, feeId: string) {
  const table =
    kind === "fee"
      ? "student_fees"
      : kind === "activity"
        ? "activity_fees"
        : kind === "transport"
          ? "transport_fees"
          : kind === "meal"
            ? "meal_fees"
            : kind === "event"
              ? "event_fees"
              : "enrollment_fees";
  return supabase.from(table).update({ is_paid: true }).eq("id", feeId);
}

/**
 * Regista pagamento presencial com tratamento de troco / adiantamento (FA) e abate de crédito.
 * Emite FR (e FA se excesso retido) via issue-fiscal-document quando emitFr !== false.
 */
export async function processStudentPayment(
  input: ProcessStudentPaymentInput,
): Promise<ProcessStudentPaymentResult> {
  const schoolId = input.schoolId?.trim();
  const studentId = input.studentId?.trim();
  if (!schoolId || !studentId) {
    return { ok: false, error: "Escola e aluno são obrigatórios." };
  }

  const valorServico = round2(input.valorServico);
  const valorEntregue = round2(input.valorEntregue);
  let creditToApply = round2(Math.max(0, input.creditToApply || 0));
  const emitFr = input.emitFr !== false;

  if (!(valorServico > 0)) {
    return { ok: false, error: "O valor do serviço deve ser superior a zero." };
  }
  if (!(valorEntregue >= 0)) {
    return { ok: false, error: "O valor entregue é inválido." };
  }

  const availableCredit = await getStudentCreditBalance(studentId);
  if (creditToApply > availableCredit + 0.01) {
    return {
      ok: false,
      error: `Crédito insuficiente (${availableCredit.toLocaleString("pt-PT")} Kz disponível).`,
    };
  }
  creditToApply = Math.min(creditToApply, availableCredit, valorServico);
  const netDue = round2(valorServico - creditToApply);

  const excess = round2(valorEntregue - netDue);
  let excessMode: ExcessMode | null = null;
  if (excess > 0.01) {
    if (input.excessMode !== "change" && input.excessMode !== "advance") {
      return {
        ok: false,
        error: "Pagamento em excesso: escolha devolver troco ou guardar como adiantamento (FA).",
      };
    }
    excessMode = input.excessMode;
  } else if (valorEntregue + 0.01 < netDue) {
    return {
      ok: false,
      error: `Valor entregue (${valorEntregue} Kz) inferior ao restante a pagar (${netDue} Kz).`,
    };
  }

  const changeReturned = excessMode === "change" ? excess : 0;
  const advanceAmount = excessMode === "advance" ? excess : 0;
  // Caixa: no troco entra só o serviço; no adiantamento entra o valor entregue.
  const amountPaid = excessMode === "advance" ? valorEntregue : netDue;

  const today = new Date().toISOString().slice(0, 10);
  const studentLabel = (input.studentName || "").trim() || "Aluno";
  const baseNotes = (input.notes || "").trim();
  const noteParts: string[] = [];
  if (baseNotes) noteParts.push(baseNotes);
  if (changeReturned > 0) {
    noteParts.push(`Troco devolvido: ${changeReturned.toLocaleString("pt-PT")} Kz`);
  }
  if (advanceAmount > 0) {
    noteParts.push(`Excedente como adiantamento (FA): ${advanceAmount.toLocaleString("pt-PT")} Kz`);
  }
  if (creditToApply > 0) {
    noteParts.push(`Abate de crédito: ${creditToApply.toLocaleString("pt-PT")} Kz`);
  }
  if (!emitFr && netDue > 0.01) {
    noteParts.push("Sem emissão de FR (a emitir depois)");
  }

  const fks = feeFk(input.kind, input.feeId);
  const insertPayload = {
    amount: amountPaid,
    amount_paid: amountPaid,
    student_id: studentId,
    payer_id: input.guardianId || null,
    payment_method: input.paymentMethod,
    method: input.method,
    proof_url: input.proofUrl || null,
    status: "validado",
    submitted_by: input.userId,
    validated_by: input.userId,
    validated_at: new Date().toISOString(),
    school_id: schoolId,
    notes: noteParts.length ? noteParts.join(" · ") : null,
    change_returned: changeReturned,
    excess_handled_as: excessMode,
    ...fks,
  };

  const { data: payRow, error: insErr } = await supabase
    .from("payments")
    .insert(insertPayload as never)
    .select("id")
    .single();

  if (insErr || !payRow?.id) {
    return { ok: false, error: insErr?.message || "Falha ao registar pagamento." };
  }
  const paymentId = payRow.id as string;

  const { error: feeErr } = await markFeePaid(input.kind, input.feeId);
  if (feeErr) {
    return { ok: false, paymentId, error: `Pagamento criado mas falha a marcar cobrança: ${feeErr.message}` };
  }

  let originalFaId: string | null = null;
  let originalFaDoc: string | null = null;
  if (creditToApply > 0.01) {
    const fa = await findLatestAdvanceInvoiceForStudent(schoolId, studentId);
    if (fa) {
      originalFaId = fa.id;
      originalFaDoc = fa.document_number;
    }
  }

  const lineDesc =
    (input.lineDescription || "").trim() ||
    (creditToApply > 0.01 && originalFaDoc
      ? `Serviços escolares (abate crédito ref. ${originalFaDoc})`
      : "Serviços escolares");

  const clienteNome = (input.clienteNome || "").trim() || "Consumidor Final";
  const clienteNif = (input.clienteNif || "").trim() || "999999999";

  let frInvoiceId: string | undefined;
  let frDocumentNumber: string | undefined;

  const shouldIssueFr = emitFr && netDue > 0.01;
  if (shouldIssueFr) {
    const frRes = await invokeIssueFiscalDocument({
      school_id: schoolId,
      doc_type: "FR",
      payment_id: paymentId,
      student_id: studentId,
      parent_profile_id: input.guardianId || null,
      enrollment_fee_id: input.kind === "enrollment" ? input.feeId : null,
      cliente_nome: clienteNome,
      cliente_nif: clienteNif,
      gross_total: netDue,
      net_total: netDue,
      tax_payable: 0,
      line_description: lineDesc,
      invoice_date: today,
      payment_method: input.paymentMethod,
      payment_date: today,
      settlement_amount: netDue,
      original_invoice_id: originalFaId,
      credit_reason: originalFaDoc ? `Abate de adiantamento ${originalFaDoc}` : null,
      change_returned: changeReturned,
      excess_handled_as: excessMode,
      exemption_code: "M11",
      exemption_reason: "Isenção no domínio da educação",
    });

    if (!frRes.ok || !frRes.invoice_id) {
      return {
        ok: false,
        paymentId,
        error: frRes.error || frRes.message || "Falha ao emitir Fatura/Recibo (FR).",
      };
    }

    frInvoiceId = frRes.invoice_id;
    frDocumentNumber = frRes.document_number;

    if (originalFaId && originalFaDoc) {
      await supabase
        .from("invoices")
        .update({
          original_invoice_id: originalFaId,
          original_document_number: originalFaDoc,
          original_invoice_number: originalFaDoc,
          credit_reason: `Abate de adiantamento ${originalFaDoc}`,
        } as never)
        .eq("id", frInvoiceId);
    }

    void submitInvoiceToAgtFe(schoolId, frInvoiceId).catch(() => undefined);
  }

  if (creditToApply > 0.01) {
    const debit = await postStudentCredit({
      schoolId,
      studentId,
      direction: "debit",
      amount: creditToApply,
      reason: "apply_to_invoice",
      guardianId: input.guardianId,
      sourceInvoiceId: originalFaId,
      appliedInvoiceId: frInvoiceId || null,
      notes: frDocumentNumber
        ? `Abate na FR ${frDocumentNumber}`
        : `Abate de crédito no pagamento (sem FR)`,
    });
    if (!debit.ok) {
      return {
        ok: false,
        paymentId,
        frInvoiceId,
        frDocumentNumber,
        error: frInvoiceId
          ? `FR emitida mas falha no abate de crédito: ${debit.error}`
          : `Pagamento registado mas falha no abate de crédito: ${debit.error}`,
      };
    }
  }

  let faInvoiceId: string | undefined;
  let faDocumentNumber: string | undefined;

  if (advanceAmount > 0.01) {
    const faDesc = `Adiantamento referente a propina futura — Aluno ${studentLabel}`;
    const faRes = await invokeIssueFiscalDocument({
      school_id: schoolId,
      doc_type: "FA",
      payment_id: paymentId,
      student_id: studentId,
      parent_profile_id: input.guardianId || null,
      cliente_nome: clienteNome,
      cliente_nif: clienteNif,
      gross_total: advanceAmount,
      net_total: advanceAmount,
      tax_payable: 0,
      line_description: faDesc,
      invoice_date: today,
      payment_method: input.paymentMethod,
      payment_date: today,
      settlement_amount: advanceAmount,
      excess_handled_as: "advance",
      exemption_code: "M11",
      exemption_reason: "Isenção no domínio da educação",
    });

    if (!faRes.ok || !faRes.invoice_id) {
      return {
        ok: false,
        paymentId,
        frInvoiceId,
        frDocumentNumber,
        error:
          faRes.error ||
          faRes.message ||
          (frInvoiceId
            ? "FR emitida mas falha ao emitir FA de adiantamento."
            : "Falha ao emitir FA de adiantamento."),
      };
    }

    faInvoiceId = faRes.invoice_id;
    faDocumentNumber = faRes.document_number;

    await supabase
      .from("payments")
      .update({
        advance_invoice_id: faInvoiceId,
        excess_handled_as: "advance",
      } as never)
      .eq("id", paymentId);

    if (frInvoiceId) {
      await supabase
        .from("invoices")
        .update({
          advance_invoice_id: faInvoiceId,
          excess_handled_as: "advance",
        } as never)
        .eq("id", frInvoiceId);
    }

    const credit = await postStudentCredit({
      schoolId,
      studentId,
      direction: "credit",
      amount: advanceAmount,
      reason: "advance_fa",
      guardianId: input.guardianId,
      sourceInvoiceId: faInvoiceId,
      notes: `FA ${faDocumentNumber || faInvoiceId}`,
    });
    if (!credit.ok) {
      return {
        ok: false,
        paymentId,
        frInvoiceId,
        frDocumentNumber,
        faInvoiceId,
        faDocumentNumber,
        error: `FA emitida mas falha ao creditar aluno: ${credit.error}`,
      };
    }

    void submitInvoiceToAgtFe(schoolId, faInvoiceId).catch(() => undefined);
  }

  const creditBalanceAfter = await getStudentCreditBalance(studentId);

  return {
    ok: true,
    paymentId,
    frInvoiceId,
    frDocumentNumber,
    faInvoiceId,
    faDocumentNumber,
    changeReturned,
    excessHandledAs: excessMode,
    creditApplied: creditToApply,
    creditBalanceAfter,
  };
}

/** Emite apenas FA (adiantamento avulso) e credita o aluno. */
export async function issueAdvanceInvoice(params: {
  schoolId: string;
  studentId: string;
  amount: number;
  studentName?: string | null;
  guardianId?: string | null;
  clienteNome?: string | null;
  clienteNif?: string | null;
  paymentMethod?: string;
  paymentId?: string | null;
}): Promise<ProcessStudentPaymentResult> {
  const amount = round2(params.amount);
  if (!(amount > 0)) return { ok: false, error: "Montante de adiantamento inválido." };
  const today = new Date().toISOString().slice(0, 10);
  const label = (params.studentName || "").trim() || "Aluno";

  const faRes = await invokeIssueFiscalDocument({
    school_id: params.schoolId,
    doc_type: "FA",
    payment_id: params.paymentId || null,
    student_id: params.studentId,
    parent_profile_id: params.guardianId || null,
    cliente_nome: params.clienteNome || "Consumidor Final",
    cliente_nif: params.clienteNif || "999999999",
    gross_total: amount,
    net_total: amount,
    tax_payable: 0,
    line_description: `Adiantamento referente a propina futura — Aluno ${label}`,
    invoice_date: today,
    payment_method: params.paymentMethod || "NUMERARIO",
    payment_date: today,
    settlement_amount: amount,
    excess_handled_as: "advance",
    exemption_code: "M11",
    exemption_reason: "Isenção no domínio da educação",
  });

  if (!faRes.ok || !faRes.invoice_id) {
    return { ok: false, error: faRes.error || faRes.message || "Falha ao emitir FA." };
  }

  const credit = await postStudentCredit({
    schoolId: params.schoolId,
    studentId: params.studentId,
    direction: "credit",
    amount,
    reason: "advance_fa",
    guardianId: params.guardianId,
    sourceInvoiceId: faRes.invoice_id,
    notes: `FA ${faRes.document_number || faRes.invoice_id}`,
  });
  if (!credit.ok) {
    return {
      ok: false,
      faInvoiceId: faRes.invoice_id,
      faDocumentNumber: faRes.document_number,
      error: credit.error,
    };
  }

  void submitInvoiceToAgtFe(params.schoolId, faRes.invoice_id).catch(() => undefined);

  return {
    ok: true,
    faInvoiceId: faRes.invoice_id,
    faDocumentNumber: faRes.document_number,
    creditBalanceAfter: await getStudentCreditBalance(params.studentId),
  };
}

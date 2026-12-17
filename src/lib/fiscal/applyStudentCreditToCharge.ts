import { supabase } from "@/integrations/supabase/client";
import { getStudentCreditBalance, postStudentCredit } from "@/lib/fiscal/studentCreditService";

export type ApplyStudentCreditToChargeInput = {
  schoolId: string;
  studentId: string;
  /** Montante a debitar do crédito do aluno */
  amount: number;
  guardianId?: string | null;
  paymentId?: string | null;
  notes?: string | null;
  /** Se true e houver paymentId, reduz amount/amount_paid pelo abate */
  reducePaymentAmount?: boolean;
};

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Debita crédito do aluno (ledger) e, opcionalmente, ajusta o pagamento ligado.
 */
export async function applyStudentCreditToCharge(
  input: ApplyStudentCreditToChargeInput,
): Promise<{ ok: true; applied: number; balanceAfter: number } | { ok: false; error: string }> {
  const schoolId = input.schoolId?.trim();
  const studentId = input.studentId?.trim();
  if (!schoolId || !studentId) {
    return { ok: false, error: "Escola e aluno são obrigatórios." };
  }

  let amount = round2(Math.max(0, input.amount));
  if (!(amount > 0.01)) {
    return { ok: true, applied: 0, balanceAfter: await getStudentCreditBalance(studentId) };
  }

  const available = await getStudentCreditBalance(studentId);
  amount = Math.min(amount, available);
  if (!(amount > 0.01)) {
    return { ok: true, applied: 0, balanceAfter: available };
  }

  let appliedInvoiceId: string | null = null;
  if (input.paymentId) {
    const { data: payInv } = await supabase
      .from("payments")
      .select("invoice_id")
      .eq("id", input.paymentId)
      .maybeSingle();
    appliedInvoiceId = (payInv as { invoice_id?: string | null } | null)?.invoice_id ?? null;
  }

  const creditNote = input.notes?.trim() || `Abate de crédito: ${amount.toLocaleString("pt-PT")} Kz`;

  const debit = await postStudentCredit({
    schoolId,
    studentId,
    direction: "debit",
    amount,
    reason: "apply_to_invoice",
    guardianId: input.guardianId,
    appliedInvoiceId,
    notes: creditNote,
  });
  if (!debit.ok) {
    return { ok: false, error: debit.error };
  }

  if (input.paymentId && input.reducePaymentAmount) {
    const { data: pay } = await supabase
      .from("payments")
      .select("amount, amount_paid, notes")
      .eq("id", input.paymentId)
      .maybeSingle();
    if (pay) {
      const prevPaid = round2(Number(pay.amount_paid) || Number(pay.amount) || 0);
      const nextPaid = Math.max(0, round2(prevPaid - amount));
      const prevNotes = String(pay.notes || "").trim();
      await supabase
        .from("payments")
        .update({
          amount: nextPaid,
          amount_paid: nextPaid,
          notes: prevNotes ? `${prevNotes} · ${creditNote}` : creditNote,
        } as never)
        .eq("id", input.paymentId);
    }
  } else if (input.paymentId) {
    const { data: pay } = await supabase.from("payments").select("notes").eq("id", input.paymentId).maybeSingle();
    const prevNotes = String((pay as { notes?: string } | null)?.notes || "").trim();
    await supabase
      .from("payments")
      .update({
        notes: prevNotes ? `${prevNotes} · ${creditNote}` : creditNote,
      } as never)
      .eq("id", input.paymentId);
  }

  return {
    ok: true,
    applied: amount,
    balanceAfter: await getStudentCreditBalance(studentId),
  };
}

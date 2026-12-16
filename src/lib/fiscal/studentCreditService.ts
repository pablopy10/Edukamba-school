import { supabase } from "@/integrations/supabase/client";

export type StudentCreditReason =
  | "advance_fa"
  | "credit_note"
  | "apply_to_invoice"
  | "refund"
  | "adjustment";

export type PostStudentCreditInput = {
  schoolId: string;
  studentId: string;
  direction: "credit" | "debit";
  amount: number;
  reason: StudentCreditReason;
  guardianId?: string | null;
  sourceInvoiceId?: string | null;
  appliedInvoiceId?: string | null;
  notes?: string | null;
};

/**
 * Lança um movimento no extrato de crédito do aluno (actualiza students.credit_balance via trigger).
 */
export async function postStudentCredit(input: PostStudentCreditInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const amount = Math.round((Number(input.amount) || 0) * 100) / 100;
  if (!input.schoolId || !input.studentId) {
    return { ok: false, error: "schoolId e studentId obrigatórios." };
  }
  if (!(amount > 0)) {
    return { ok: false, error: "O montante deve ser superior a zero." };
  }

  const { data, error } = await supabase.rpc("post_student_credit", {
    _school_id: input.schoolId,
    _student_id: input.studentId,
    _direction: input.direction,
    _amount: amount,
    _reason: input.reason,
    _guardian_id: input.guardianId ?? null,
    _source_invoice_id: input.sourceInvoiceId ?? null,
    _applied_invoice_id: input.appliedInvoiceId ?? null,
    _notes: input.notes ?? null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, id: String(data) };
}

export async function getStudentCreditBalance(studentId: string): Promise<number> {
  if (!studentId) return 0;
  const { data } = await supabase
    .from("students")
    .select("credit_balance")
    .eq("id", studentId)
    .maybeSingle();
  return Math.max(0, Number((data as { credit_balance?: number } | null)?.credit_balance) || 0);
}

/** Última FA com crédito residual associada ao aluno (para referência no FR de abate). */
export async function findLatestAdvanceInvoiceForStudent(
  schoolId: string,
  studentId: string,
): Promise<{ id: string; document_number: string; gross_total: number } | null> {
  const { data } = await supabase
    .from("invoices")
    .select("id, document_number, gross_total")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .eq("doc_type", "FA")
    .neq("invoice_status", "A")
    .order("invoice_issued_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data?.id) return null;
  return {
    id: data.id,
    document_number: String(data.document_number || ""),
    gross_total: Number(data.gross_total) || 0,
  };
}

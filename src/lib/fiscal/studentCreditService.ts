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

export type StudentWithCredit = {
  id: string;
  full_name: string;
  credit_balance: number;
  parent_id: string | null;
  classroom_id: string | null;
  classroom?: { id: string; name: string } | null;
};

export type StudentCreditLedgerEntry = {
  id: string;
  student_id: string;
  direction: "credit" | "debit";
  amount: number;
  reason: StudentCreditReason | string;
  notes: string | null;
  source_invoice_id: string | null;
  applied_invoice_id: string | null;
  created_at: string;
};

export const STUDENT_CREDIT_REASON_LABELS: Record<string, string> = {
  advance_fa: "Adiantamento (FA)",
  credit_note: "Nota de crédito",
  apply_to_invoice: "Abate em fatura",
  refund: "Reembolso",
  adjustment: "Ajuste",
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
  const { data, error } = await supabase
    .from("students")
    .select("credit_balance")
    .eq("id", studentId)
    .maybeSingle();
  if (error) {
    console.warn("[getStudentCreditBalance]", error.message);
    return 0;
  }
  const raw = (data as { credit_balance?: number | string | null } | null)?.credit_balance;
  const n = typeof raw === "string" ? parseFloat(raw) : Number(raw);
  return Math.max(0, Number.isFinite(n) ? n : 0);
}

/** Alunos da escola com saldo de crédito > 0. */
export async function listStudentsWithCredit(
  schoolId: string,
): Promise<{ ok: true; rows: StudentWithCredit[] } | { ok: false; error: string }> {
  if (!schoolId) return { ok: false, error: "Escola em falta." };
  const { data, error } = await supabase
    .from("students")
    .select("id, full_name, credit_balance, parent_id, classroom_id, classroom:classrooms(id, name)")
    .eq("school_id", schoolId)
    .gt("credit_balance", 0.01)
    .order("full_name", { ascending: true });
  if (error) return { ok: false, error: error.message };
  const rows = ((data as unknown as StudentWithCredit[]) || []).map((r) => ({
    ...r,
    credit_balance: Math.max(0, Number(r.credit_balance) || 0),
  }));
  return { ok: true, rows };
}

/** Extrato de movimentos de crédito de um aluno (mais recentes primeiro). */
export async function listStudentCreditLedger(
  schoolId: string,
  studentId: string,
  limit = 100,
): Promise<{ ok: true; rows: StudentCreditLedgerEntry[] } | { ok: false; error: string }> {
  if (!schoolId || !studentId) return { ok: false, error: "Escola e aluno obrigatórios." };
  const { data, error } = await supabase
    .from("student_credit_ledger" as never)
    .select(
      "id, student_id, direction, amount, reason, notes, source_invoice_id, applied_invoice_id, created_at",
    )
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return { ok: false, error: error.message };
  const rows = ((data as unknown as StudentCreditLedgerEntry[]) || []).map((r) => ({
    ...r,
    amount: Math.max(0, Number(r.amount) || 0),
  }));
  return { ok: true, rows };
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

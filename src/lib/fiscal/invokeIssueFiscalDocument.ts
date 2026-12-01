import { supabase } from "@/integrations/supabase/client";

export type IssueFiscalDocType = "FT" | "FR" | "NC" | "ND" | "RC";

export type IssueFiscalDocumentInput = {
  school_id: string;
  doc_type: IssueFiscalDocType;
  series_code?: string;
  fiscal_year?: number;
  payment_id?: string | null;
  student_id?: string | null;
  parent_profile_id?: string | null;
  enrollment_fee_id?: string | null;
  cliente_nome?: string;
  cliente_nif?: string;
  gross_total: number;
  net_total?: number;
  tax_payable?: number;
  line_description?: string;
  invoice_date?: string;
  exemption_code?: string;
  exemption_reason?: string;
  payment_method?: string;
  payment_date?: string;
  settlement_amount?: number;
  original_invoice_id?: string | null;
  credit_reason?: string | null;
  currency?: string;
};

export type IssueFiscalDocumentResult = {
  ok: boolean;
  invoice_id?: string;
  document_number?: string;
  doc_type?: string;
  series?: string;
  doc_number?: number;
  hash_control?: string;
  digital_signature_sha1_b64?: string;
  agt_signing_plaintext?: string;
  qr_code_payload?: string;
  certification_footer?: string;
  error?: string;
  message?: string;
};

/**
 * Invoca a Edge Function `issue-fiscal-document` (RSA-SHA1 + RPC atómica).
 */
export async function invokeIssueFiscalDocument(
  input: IssueFiscalDocumentInput,
): Promise<IssueFiscalDocumentResult> {
  const { data, error } = await supabase.functions.invoke("issue-fiscal-document", {
    body: input,
  });

  if (error) {
    return {
      ok: false,
      error: error.message,
      message: error.message,
    };
  }

  const body = (data ?? {}) as IssueFiscalDocumentResult & { error?: string };
  if (!body.ok) {
    const msg = body.error || body.message || "Falha na emissão fiscal assinada.";
    return { ok: false, error: msg, message: msg };
  }

  return body;
}

/**
 * Emite FT assinada a partir de um pagamento já validado (contexto mínimo).
 */
export async function invokeIssueFiscalDocumentForPayment(
  paymentId: string,
  opts?: { doc_type?: IssueFiscalDocType },
): Promise<IssueFiscalDocumentResult> {
  const docType = opts?.doc_type ?? "FT";

  const { data: pay, error: payErr } = await supabase
    .from("payments")
    .select(
      "id, school_id, amount_paid, student_fee_id, activity_fee_id, transport_fee_id, enrollment_fee_id, meal_fee_id, event_fee_id, method, payment_date, status",
    )
    .eq("id", paymentId)
    .maybeSingle();

  if (payErr || !pay) {
    return { ok: false, error: payErr?.message || "Pagamento não encontrado." };
  }

  // Resolver aluno / encarregado / descrição
  let studentId: string | null = null;
  let parentProfileId: string | null = null;
  let clienteNome = "Consumidor Final";
  let clienteNif = "999999999";
  let lineDescription = "Serviços escolares";
  let enrollmentFeeId: string | null = pay.enrollment_fee_id ?? null;

  const tryFee = async (
    table: "student_fees" | "activity_fees" | "transport_fees" | "enrollment_fees" | "meal_fees" | "event_fees",
    id: string | null,
    label: string,
  ) => {
    if (!id || studentId) return;
    const { data: row } = await supabase.from(table).select("student_id").eq("id", id).maybeSingle();
    if (row?.student_id) {
      studentId = row.student_id;
      lineDescription = label;
    }
  };

  await tryFee("student_fees", pay.student_fee_id, "Propina");
  await tryFee("activity_fees", pay.activity_fee_id, "Extracurricular");
  await tryFee("transport_fees", pay.transport_fee_id, "Transporte");
  await tryFee("enrollment_fees", pay.enrollment_fee_id, "Matrícula");
  await tryFee("meal_fees", pay.meal_fee_id, "Refeição");
  await tryFee("event_fees", pay.event_fee_id, "Evento");

  if (studentId) {
    const { data: stud } = await supabase
      .from("students")
      .select("full_name, tax_id, parent_id")
      .eq("id", studentId)
      .maybeSingle();
    if (stud) {
      parentProfileId = stud.parent_id;
      if (stud.tax_id?.trim()) clienteNif = stud.tax_id.trim();
      if (stud.parent_id) {
        const { data: parent } = await supabase
          .from("profiles")
          .select("full_name, tax_id")
          .eq("id", stud.parent_id)
          .maybeSingle();
        if (parent?.full_name) clienteNome = parent.full_name;
        if (parent?.tax_id?.trim()) clienteNif = parent.tax_id.trim();
      } else if (stud.full_name) {
        clienteNome = stud.full_name;
      }
    }
  }

  const amount = Number(pay.amount_paid) || 0;
  const invoiceDate = (pay.payment_date || new Date().toISOString()).slice(0, 10);

  return invokeIssueFiscalDocument({
    school_id: pay.school_id,
    doc_type: docType,
    payment_id: pay.id,
    student_id: studentId,
    parent_profile_id: parentProfileId,
    enrollment_fee_id: enrollmentFeeId,
    cliente_nome: clienteNome,
    cliente_nif: clienteNif,
    gross_total: amount,
    net_total: amount,
    tax_payable: 0,
    line_description: `${lineDescription}:${amount.toFixed(2)}:0_M11`,
    invoice_date: invoiceDate,
    payment_method: pay.method || "Numerário",
    payment_date: invoiceDate,
    settlement_amount: docType === "FR" || docType === "RC" ? amount : 0,
    exemption_code: "M11",
    exemption_reason: "Isenção no domínio da educação",
  });
}

import { supabase } from "@/integrations/supabase/client";

/**
 * Calcula desconto de pronto pagamento se a escola tiver a regra activa
 * e a data de pagamento for ≥ N dias antes do vencimento.
 */
export async function computeEarlyPaymentDiscount(opts: {
  schoolId: string;
  amountDue: number;
  dueDateYYYYMMDD: string;
  paymentDateYYYYMMDD?: string;
}): Promise<{ discountAmount: number; percent: number; applied: boolean }> {
  const { data: school } = await supabase
    .from("schools")
    .select("early_payment_discount_enabled, early_payment_discount_percent, early_payment_days_before")
    .eq("id", opts.schoolId)
    .maybeSingle();

  if (!school || !(school as { early_payment_discount_enabled?: boolean }).early_payment_discount_enabled) {
    return { discountAmount: 0, percent: 0, applied: false };
  }

  const pct = Number((school as { early_payment_discount_percent?: number }).early_payment_discount_percent) || 0;
  const days = Number((school as { early_payment_days_before?: number }).early_payment_days_before) || 5;
  if (pct <= 0) return { discountAmount: 0, percent: 0, applied: false };

  const pay = (opts.paymentDateYYYYMMDD || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const due = opts.dueDateYYYYMMDD.slice(0, 10);
  const payMs = Date.parse(pay + "T12:00:00");
  const dueMs = Date.parse(due + "T12:00:00");
  if (!Number.isFinite(payMs) || !Number.isFinite(dueMs)) {
    return { discountAmount: 0, percent: 0, applied: false };
  }
  const diffDays = Math.floor((dueMs - payMs) / (24 * 60 * 60 * 1000));
  if (diffDays < days) return { discountAmount: 0, percent: pct, applied: false };

  const discountAmount = Math.round(((opts.amountDue * pct) / 100) * 100) / 100;
  return { discountAmount, percent: pct, applied: discountAmount > 0 };
}

/** Aplica bolsas activas do aluno sobre um montante (tuition/enrollment/all). */
export async function applyScholarshipDiscount(opts: {
  schoolId: string;
  studentId: string;
  amount: number;
  appliesTo: "tuition" | "enrollment" | "all";
}): Promise<{ amountAfter: number; discount: number; scholarshipName?: string }> {
  const { data: rows } = await supabase
    .from("scholarships")
    .select("name, discount_type, discount_value, applies_to")
    .eq("school_id", opts.schoolId)
    .eq("student_id", opts.studentId)
    .eq("is_active", true);

  let amount = opts.amount;
  let discount = 0;
  let scholarshipName: string | undefined;

  for (const s of rows || []) {
    const applies = String(s.applies_to || "tuition");
    if (applies !== "all" && applies !== opts.appliesTo) continue;
    const type = String(s.discount_type || "percent");
    const value = Number(s.discount_value) || 0;
    let d = 0;
    if (type === "full") d = amount;
    else if (type === "percent") d = Math.round(((amount * value) / 100) * 100) / 100;
    else d = Math.min(amount, value);
    if (d > discount) {
      discount = d;
      scholarshipName = s.name || "Bolsa";
    }
  }

  return {
    amountAfter: Math.max(0, Math.round((amount - discount) * 100) / 100),
    discount,
    scholarshipName,
  };
}

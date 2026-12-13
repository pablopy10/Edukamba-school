import { supabase } from "@/integrations/supabase/client";
import { BillingEngineService, type BillingLineItemInput } from "@/lib/fiscal/services/billingEngineService";
import { assertCanIssueFr } from "@/lib/fiscal/fiscalGuards";
import { submitInvoiceToAgtFe } from "@/lib/fiscal/feSubmitGate";

export type PosCartLine = {
  itemType: "PROPINA" | "TRANSPORTE" | "REFEICAO" | "MATERIAL" | "EXTRACURRICULAR" | "EXAME" | "OUTRO";
  description: string;
  amount: number;
  quantity?: number;
  /** Optional FK to settle */
  studentFeeId?: string | null;
  transportFeeId?: string | null;
  mealFeeId?: string | null;
  activityFeeId?: string | null;
  enrollmentFeeId?: string | null;
};

export type PosTender = {
  method: "numerario" | "tpa" | "transferencia" | "multicaixa" | "outro";
  amount: number;
};

export type PosCheckoutInput = {
  schoolId: string;
  studentId: string;
  parentProfileId?: string | null;
  customerName?: string | null;
  customerNif?: string | null;
  lines: PosCartLine[];
  tenders: PosTender[];
  posTerminalId?: string | null;
  cashSessionId?: string | null;
  seriesCode?: string;
  docType?: "FR" | "FT";
  sendEmailWithPdf?: boolean;
};

export type PosCheckoutResult = {
  ok: boolean;
  message?: string;
  paymentId?: string;
  invoiceId?: string;
  documentNumber?: string;
};

/**
 * Balcão POS: multi-linha + splits → um payment + payment_items + tenders + FR/FT.
 */
export async function checkoutPosCart(input: PosCheckoutInput): Promise<PosCheckoutResult> {
  if (!input.lines.length) return { ok: false, message: "Carrinho vazio." };
  if (!input.tenders.length) return { ok: false, message: "Indique pelo menos um meio de pagamento." };

  const lineTotal = input.lines.reduce((s, l) => s + (l.amount || 0) * (l.quantity || 1), 0);
  const tenderTotal = input.tenders.reduce((s, t) => s + (t.amount || 0), 0);
  if (Math.abs(lineTotal - tenderTotal) > 0.05) {
    return {
      ok: false,
      message: `Totais não batem: serviços ${lineTotal.toFixed(2)} vs pagamentos ${tenderTotal.toFixed(2)}.`,
    };
  }

  const primaryMethod = input.tenders.length === 1
    ? input.tenders[0].method
    : "misto";

  const methodLabel =
    primaryMethod === "numerario"
      ? "Numerário"
      : primaryMethod === "tpa"
        ? "TPA"
        : primaryMethod === "transferencia"
          ? "Transferência"
          : primaryMethod === "multicaixa"
            ? "Multicaixa"
            : primaryMethod === "misto"
              ? "Misto"
              : "Outro";

  const first = input.lines[0];
  const { data: pay, error: payErr } = await supabase
    .from("payments")
    .insert({
      school_id: input.schoolId,
      amount_paid: lineTotal,
      method: methodLabel,
      payment_date: new Date().toISOString().slice(0, 10),
      status: "validado",
      student_fee_id: first.studentFeeId || null,
      transport_fee_id: first.transportFeeId || null,
      meal_fee_id: first.mealFeeId || null,
      activity_fee_id: first.activityFeeId || null,
      enrollment_fee_id: first.enrollmentFeeId || null,
      is_pos_checkout: true,
      pos_terminal_id: input.posTerminalId || null,
      cash_session_id: input.cashSessionId || null,
    } as never)
    .select("id")
    .single();

  if (payErr || !pay) {
    return { ok: false, message: payErr?.message || "Falha ao criar pagamento POS." };
  }

  const paymentId = pay.id as string;

  const mapItemType = (t: PosCartLine["itemType"]) => {
    switch (t) {
      case "PROPINA":
        return "TUITION";
      case "TRANSPORTE":
        return "TRANSPORT";
      case "REFEICAO":
        return "MEAL";
      case "EXTRACURRICULAR":
        return "ACTIVITY";
      case "MATERIAL":
        return "UNIFORM";
      case "EXAME":
        return "OTHER";
      default:
        return "OTHER";
    }
  };

  const items = input.lines.map((l) => {
    const qty = l.quantity || 1;
    const gross = (l.amount || 0) * qty;
    return {
      payment_id: paymentId,
      school_id: input.schoolId,
      item_type: mapItemType(l.itemType),
      description: l.description,
      quantity: qty,
      unit_price: l.amount,
      discount_amount: 0,
      tax_id: "ISE",
      tax_percentage: 0,
      tax_exemption_code: "M11",
      tax_exemption_reason: "Isenção no domínio da educação",
      total_net: gross,
      total_tax: 0,
      total_gross: gross,
    };
  });

  const { error: itemsErr } = await supabase.from("payment_items").insert(items as never);
  if (itemsErr) {
    console.warn("payment_items insert:", itemsErr.message);
  }

  const tenderRows = input.tenders.map((t) => ({
    payment_id: paymentId,
    school_id: input.schoolId,
    method: t.method,
    amount: t.amount,
  }));
  const { error: tendErr } = await supabase.from("payment_tenders").insert(tenderRows as never);
  if (tendErr) {
    return { ok: false, message: tendErr.message, paymentId };
  }

  const docType = input.docType || "FR";
  if (docType === "FR") {
    try {
      await assertCanIssueFr(paymentId);
    } catch (e) {
      return {
        ok: false,
        paymentId,
        message: e instanceof Error ? e.message : String(e),
      };
    }
  }

  const billingLines: BillingLineItemInput[] = input.lines.map((l) => ({
    itemType: l.itemType,
    description: l.description,
    quantity: l.quantity || 1,
    unitPrice: l.amount,
    taxPercentage: 0,
    taxExemptionCode: "M11",
    taxExemptionReason: "Isenção no domínio da educação",
  }));

  const result =
    docType === "FT"
      ? await BillingEngineService.issueCreditInvoice({
          schoolId: input.schoolId,
          studentId: input.studentId,
          parentProfileId: input.parentProfileId,
          customerName: input.customerName,
          customerNif: input.customerNif,
          seriesCode: input.seriesCode,
          dueDate: new Date().toISOString().slice(0, 10),
          lines: billingLines,
          sendEmailWithPdf: input.sendEmailWithPdf,
        })
      : await BillingEngineService.issueCashInvoice({
          schoolId: input.schoolId,
          studentId: input.studentId,
          parentProfileId: input.parentProfileId,
          customerName: input.customerName,
          customerNif: input.customerNif,
          seriesCode: input.seriesCode,
          paymentId,
          paymentMethod: methodLabel,
          lines: billingLines,
          sendEmailWithPdf: input.sendEmailWithPdf,
        });

  if (!result.ok || !result.invoiceId) {
    return { ok: false, paymentId, message: result.message || "Emissão fiscal falhou." };
  }

  await submitInvoiceToAgtFe({
    schoolId: input.schoolId,
    invoiceId: result.invoiceId,
    strict: false,
  });

  // Mark linked fees paid when FR
  if (docType === "FR") {
    for (const l of input.lines) {
      if (l.studentFeeId) {
        await supabase.from("student_fees").update({ is_paid: true }).eq("id", l.studentFeeId);
      }
      if (l.transportFeeId) {
        await supabase.from("transport_fees").update({ is_paid: true } as never).eq("id", l.transportFeeId);
      }
      if (l.mealFeeId) {
        await supabase.from("meal_fees").update({ is_paid: true } as never).eq("id", l.mealFeeId);
      }
      if (l.activityFeeId) {
        await supabase.from("activity_fees").update({ is_paid: true } as never).eq("id", l.activityFeeId);
      }
      if (l.enrollmentFeeId) {
        await supabase.from("enrollment_fees").update({ is_paid: true } as never).eq("id", l.enrollmentFeeId);
      }
    }
  }

  return {
    ok: true,
    paymentId,
    invoiceId: result.invoiceId,
    documentNumber: result.documentNumber,
  };
}

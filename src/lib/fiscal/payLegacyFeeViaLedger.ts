import { supabase } from "@/integrations/supabase/client";
import { payBillingItemNow, type CheckoutBillingResult } from "@/lib/fiscal/billingLedgerService";

const TABLE_MAP: Record<string, string> = {
  student_fees: "student_fees",
  transport_fees: "transport_fees",
  activity_fees: "activity_fees",
  meal_fees: "meal_fees",
  enrollment_fees: "enrollment_fees",
  event_fees: "event_fees",
};

/**
 * 1-clique a partir dos módulos legados: resolve billing_item pela fee e emite FR.
 * Preferir este caminho em vez de emissão fiscal directa no módulo.
 */
export async function payLegacyFeeViaLedger(
  legacyTable: keyof typeof TABLE_MAP | string,
  legacyFeeId: string,
): Promise<CheckoutBillingResult> {
  const table = TABLE_MAP[legacyTable] || legacyTable;
  const { data: item, error } = await supabase
    .from("billing_items")
    .select("id, status")
    .eq("legacy_fee_table", table)
    .eq("legacy_fee_id", legacyFeeId)
    .neq("status", "CANCELLED")
    .maybeSingle();

  if (error) return { ok: false, message: error.message };
  if (!item) {
    return {
      ok: false,
      message: "Lançamento não encontrado no ledger. Aguarde sync ou regenere cobranças.",
    };
  }
  if (item.status !== "PENDING") {
    return { ok: false, message: `Lançamento em estado ${item.status}.` };
  }
  return payBillingItemNow(item.id);
}

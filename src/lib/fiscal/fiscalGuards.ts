import { supabase } from "@/integrations/supabase/client";
import type { IssueFiscalDocType } from "@/lib/fiscal/invokeIssueFiscalDocument";

/**
 * Travas anti-erro fiscal: FR sobre FT aberta, e escolha guiada FT vs FR vs RC.
 */

export async function hasOpenFtForPayment(paymentId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("has_open_ft_for_payment", {
    p_payment_id: paymentId,
  });
  if (!error && typeof data === "boolean") return data;

  // Fallback client-side if RPC not yet migrated
  const { data: rows } = await supabase
    .from("invoices")
    .select("id, doc_type, invoice_status, credit_status")
    .eq("payment_id", paymentId);
  return (rows || []).some(
    (i) =>
      String(i.doc_type || "").toUpperCase() === "FT" &&
      String(i.invoice_status || "N").toUpperCase() !== "A" &&
      String(i.credit_status || "NONE").toUpperCase() !== "FULLY_CREDITED",
  );
}

export type SuggestedFiscalDoc = {
  docType: IssueFiscalDocType;
  blocked: boolean;
  reason?: string;
  hint: string;
};

/**
 * Regras UX:
 * - Pronto pagamento / liquidação imediata → FR
 * - A crédito (sem liquidação) → FT
 * - Liquidar FT existente → RC (nunca FR)
 */
export async function suggestDocTypeForPayment(opts: {
  paymentId?: string | null;
  isImmediateSettlement: boolean;
}): Promise<SuggestedFiscalDoc> {
  if (opts.paymentId) {
    const openFt = await hasOpenFtForPayment(opts.paymentId);
    if (openFt) {
      if (opts.isImmediateSettlement) {
        return {
          docType: "RC",
          blocked: false,
          hint: "Existe FT aberta: emita Recibo (RC) para liquidar. FR bloqueada.",
        };
      }
      return {
        docType: "RC",
        blocked: true,
        reason: "Já existe FT aberta para este pagamento. Não emita outra FT/FR — use RC, NC ou RE.",
        hint: "Use RC para liquidar ou NC/RE para rectificar.",
      };
    }

    const { data: existing } = await supabase
      .from("invoices")
      .select("id, doc_type, invoice_status")
      .eq("payment_id", opts.paymentId)
      .limit(5);
    const active = (existing || []).filter(
      (i) => String(i.invoice_status || "N").toUpperCase() !== "A",
    );
    if (active.length > 0) {
      return {
        docType: "RC",
        blocked: true,
        reason: "Já existe documento fiscal ligado a este pagamento.",
        hint: "Evite duplicar. Descarregue o PDF existente ou emita NC/RE se necessário.",
      };
    }
  }

  if (opts.isImmediateSettlement) {
    return {
      docType: "FR",
      blocked: false,
      hint: "Pronto pagamento: emitir Fatura/Recibo (FR).",
    };
  }

  return {
    docType: "FT",
    blocked: false,
    hint: "A crédito: emitir Fatura (FT). Liquidação posterior via RC.",
  };
}

export async function assertCanIssueFr(paymentId: string | null | undefined): Promise<void> {
  if (!paymentId) return;
  const open = await hasOpenFtForPayment(paymentId);
  if (open) {
    throw new Error(
      "Não é permitido emitir FR enquanto existir FT aberta para o mesmo pagamento. Emita RC ou NC/RE.",
    );
  }
}

import { supabase } from "@/integrations/supabase/client";
import { emitFiscalInvoiceDirect } from "./emitFiscalInvoiceDirect";
import { invokeIssueFiscalDocumentForPayment } from "./invokeIssueFiscalDocument";

export type EmitFiscalInvoicesResult = {
  payment_id: string;
  status: "emitted" | "skipped" | "error";
  detail?: string;
  /** UUID da FT na tabela invoices (novo ou já existente no caso ignorado por duplicado). */
  invoice_id?: string;
  /** Ex.: FT EDK/42 — apenas quando invoice_id existe. */
  document_number?: string;
};

type EdgeBody = {
  results?: EmitFiscalInvoicesResult[];
  error?: string;
};

const GENERIC_EMIT_FAIL = "Não foi possível gerar a FT automaticamente.";

/** Texto legível para toasts quando a emissão falha ou é ignorada (prioriza `detail` da Edge). */
export function formatEmitFiscalInvoicesFailureDescription(
  results: EmitFiscalInvoicesResult[] | undefined,
  options?: { includeSkipped?: boolean; topLevelMessage?: string },
): string {
  const includeSkipped = options?.includeSkipped ?? false;
  const lines: string[] = [];

  for (const r of results ?? []) {
    if (r.status === "error") {
      const d = r.detail?.trim();
      lines.push(d || `Erro no pagamento ${r.payment_id.slice(0, 8)}…`);
    } else if (includeSkipped && r.status === "skipped") {
      const d = r.detail?.trim();
      if (d) lines.push(d);
    }
  }

  const unique = [...new Set(lines)].filter(Boolean);
  if (unique.length > 0) {
    const head = unique.slice(0, 3).join(" · ");
    if (unique.length > 3) return `${head} · (+${unique.length - 3})`;
    return head;
  }

  const top = options?.topLevelMessage?.trim();
  if (top) return top;
  return GENERIC_EMIT_FAIL;
}

/**
 * Emite FT assinada (RSA-SHA1) para cada pagamento.
 * Ordem: issue-fiscal-document → emitFiscalInvoiceDirect.
 * Não usa validate_and_invoice_payment (hash fictício + descrição genérica "Propina").
 */
export async function invokeEmitFiscalInvoices(paymentIds: string[]): Promise<{
  ok: boolean;
  results?: EmitFiscalInvoicesResult[];
  message?: string;
}> {
  const ids = [...new Set(paymentIds.filter(Boolean))];
  if (ids.length === 0) return { ok: true, results: [] };

  const finalResults: EmitFiscalInvoicesResult[] = [];

  for (const pid of ids) {
    try {
      // 1. Edge Function oficial com assinatura RSA-SHA1 + RPC atómica
      const signed = await invokeIssueFiscalDocumentForPayment(pid, { doc_type: "FT" });
      if (signed.ok && signed.invoice_id) {
        finalResults.push({
          payment_id: pid,
          status: "emitted",
          invoice_id: signed.invoice_id,
          document_number: signed.document_number,
        });
        continue;
      }

      if (signed.error) {
        console.warn("[invokeEmitFiscalInvoices] issue-fiscal-document:", signed.error);
      }

      // 2. Fallback: emissão directa no cliente (assinatura RSA-SHA1)
      const directRes = await emitFiscalInvoiceDirect(pid);
      if (directRes.ok && directRes.invoice_id) {
        finalResults.push({
          payment_id: pid,
          status: "emitted",
          invoice_id: directRes.invoice_id,
          document_number: directRes.document_number,
        });
      } else {
        finalResults.push({
          payment_id: pid,
          status: "error",
          detail:
            signed.error ||
            directRes.message ||
            "Falha na emissão da fatura fiscal.",
        });
      }
    } catch (err: unknown) {
      finalResults.push({
        payment_id: pid,
        status: "error",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const anyErr = finalResults.some((r) => r.status === "error");
  return {
    ok: !anyErr,
    results: finalResults,
    message: anyErr ? formatEmitFiscalInvoicesFailureDescription(finalResults) : undefined,
  };
}

/** @deprecated Mantido para compatibilidade de tipos em testes legados. */
export type { EdgeBody };

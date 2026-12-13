import { submitInvoicesToAgt } from "@/lib/fiscal/agtFeV2/invokeAgtElectronicBilling";
import { supabase } from "@/integrations/supabase/client";

/**
 * Comunicação FE: tenta registarFactura e actualiza agt_sync_status.
 * Modo strict: falha se não conseguir comunicar (quando school.agt_fe_enabled).
 */
export async function submitInvoiceToAgtFe(opts: {
  schoolId: string;
  invoiceId: string;
  strict?: boolean;
}): Promise<{ ok: boolean; message?: string; requestId?: string | null }> {
  const { data: school } = await supabase
    .from("schools")
    .select("id, agt_fe_enabled")
    .eq("id", opts.schoolId)
    .maybeSingle();

  if (!school?.agt_fe_enabled) {
    await supabase
      .from("invoices")
      .update({ agt_sync_status: "LOCAL_ONLY" } as never)
      .eq("id", opts.invoiceId);
    return { ok: true, message: "FE desactivado — documento LOCAL_ONLY." };
  }

  try {
    await supabase
      .from("invoices")
      .update({ agt_sync_status: "PENDING_SUBMIT" } as never)
      .eq("id", opts.invoiceId);

    const result = (await submitInvoicesToAgt(opts.schoolId, [opts.invoiceId])) as {
      ok?: boolean;
      error?: string;
      message?: string;
      requestID?: string | null;
      request_id?: string | null;
    };

    if (result?.ok === false || result?.error) {
      await supabase
        .from("invoices")
        .update({
          agt_sync_status: "INVALID",
          agt_error_list: [{ message: result.error || result.message || "Falha FE" }],
        } as never)
        .eq("id", opts.invoiceId);

      if (opts.strict) {
        return {
          ok: false,
          message: result.error || result.message || "Comunicação AGT obrigatória falhou.",
        };
      }
      return {
        ok: true,
        message: "Emitido localmente; comunicação AGT falhou (best-effort).",
      };
    }

    const requestId = result.requestID ?? result.request_id ?? null;
    await supabase
      .from("invoices")
      .update({
        agt_sync_status: "SUBMITTED_PENDING",
        agt_request_id: requestId,
        agt_submitted_at: new Date().toISOString(),
      } as never)
      .eq("id", opts.invoiceId);

    return { ok: true, requestId };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase
      .from("invoices")
      .update({
        agt_sync_status: "INVALID",
        agt_error_list: [{ message: msg }],
      } as never)
      .eq("id", opts.invoiceId);

    if (opts.strict) return { ok: false, message: msg };
    return { ok: true, message: `LOCAL_ONLY / falha FE: ${msg}` };
  }
}

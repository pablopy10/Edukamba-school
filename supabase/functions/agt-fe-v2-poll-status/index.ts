/**
 * Worker assíncrono — POST /obterEstado para submissões SUBMITTED_PENDING.
 *
 * Cron sugerido (a cada 2 min): schedule com expressão "star-slash-2 * * * *"
 * apontando para /functions/v1/agt-fe-v2-poll-status com Bearer service_role.
 *
 * Secrets: mesmos de agt-electronic-billing
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  buildSoftwareInfo,
  buildObterEstadoPayload,
  loadSoftwarePrivateKey,
  resolveEnvironment,
  agtPost,
} from "../_shared/agtFeV2/client.ts";
import { decryptPrivateKeyPem } from "../_shared/agtFeV2/schoolCrypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!auth.includes(serviceKey) && Deno.env.get("ALLOW_PUBLIC_POLL") !== "true") {
      // Aceita service role ou cron com bearer service role
      const token = auth.replace(/^Bearer\s+/i, "");
      if (token !== serviceKey) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      serviceKey,
    );

    const nowIso = new Date().toISOString();
    const { data: pending, error } = await admin
      .from("agt_submissions")
      .select("id, school_id, request_id, attempt_count, tax_registration_number")
      .eq("endpoint", "registarFactura")
      .in("status", ["ACCEPTED", "PROCESSING", "RATE_LIMITED", "PENDING"])
      .not("request_id", "is", null)
      .or(`next_poll_at.is.null,next_poll_at.lte.${nowIso}`)
      .order("next_poll_at", { ascending: true, nullsFirst: true })
      .limit(20);

    if (error) throw new Error(error.message);

    const softwareInfo = buildSoftwareInfo(loadSoftwarePrivateKey());
    const results: Record<string, unknown>[] = [];

    for (const row of pending || []) {
      const requestID = String(row.request_id || "");
      if (!requestID) continue;

      const { data: school } = await admin
        .from("schools")
        .select("nif, agt_encrypted_private_key, agt_fe_environment")
        .eq("id", row.school_id)
        .maybeSingle();

      if (!school?.agt_encrypted_private_key) {
        results.push({ id: row.id, error: "sem chave escola" });
        continue;
      }

      const schoolKey = decryptPrivateKeyPem(school.agt_encrypted_private_key);
      const nif = String(school.nif || row.tax_registration_number);
      const env = resolveEnvironment(school.agt_fe_environment);

      const payload = buildObterEstadoPayload({
        taxRegistrationNumber: nif,
        requestID,
        softwareInfo,
        schoolPrivateKeyPem: schoolKey,
      });

      const http = await agtPost("obterEstado", payload, env);
      const resultCode = Number(http.body.resultCode ?? -1);
      const attempt = Number(row.attempt_count || 0) + 1;

      if (resultCode === 7 || resultCode === 8 || http.status === 429 || http.status === 422) {
        const delayMs = http.status === 429 ? 300_000 : 120_000;
        await admin
          .from("agt_submissions")
          .update({
            status: http.status === 429 ? "RATE_LIMITED" : "PROCESSING",
            response: http.body,
            result_code: resultCode,
            attempt_count: attempt,
            last_polled_at: nowIso,
            next_poll_at: new Date(Date.now() + delayMs).toISOString(),
            updated_at: nowIso,
          })
          .eq("id", row.id);
        results.push({ id: row.id, requestID, pending: true, resultCode, status: http.status });
        continue;
      }

      const docList = (http.body.documentStatusList || []) as Array<Record<string, unknown>>;
      for (const d of docList) {
        const documentNo = String(d.documentNo || "");
        const documentStatus = String(d.documentStatus || "");
        if (!documentNo) continue;

        if (documentStatus === "V") {
          await admin
            .from("invoices")
            .update({
              agt_sync_status: "VALIDATED",
              agt_document_status: "V",
              agt_validation_status: "V",
              agt_validated_at: nowIso,
              agt_error_list: null,
            })
            .eq("school_id", row.school_id)
            .eq("document_number", documentNo);
        } else if (documentStatus === "I") {
          await admin
            .from("invoices")
            .update({
              agt_sync_status: "INVALID",
              agt_document_status: "I",
              agt_validation_status: "I",
              agt_error_list: d.errorList ?? null,
              agt_rejected_document_no: documentNo,
            })
            .eq("school_id", row.school_id)
            .eq("document_number", documentNo);
        }
      }

      await admin
        .from("agt_submissions")
        .update({
          status: "COMPLETED",
          response: http.body,
          result_code: resultCode,
          attempt_count: attempt,
          last_polled_at: nowIso,
          next_poll_at: null,
          updated_at: nowIso,
        })
        .eq("id", row.id);

      results.push({ id: row.id, requestID, completed: true, resultCode, docs: docList.length });
    }

    return new Response(JSON.stringify({ ok: true, polled: results.length, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

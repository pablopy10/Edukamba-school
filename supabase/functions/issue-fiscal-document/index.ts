/**
 * issue-fiscal-document — Motor de assinatura criptográfica AGT (RSA-SHA1)
 *
 * Secret obrigatório: AGT_PRIVATE_KEY (PEM PKCS#1 ou PKCS#8; \\n literais ok)
 * Fallback aceite: AGT_RSA_PRIVATE_KEY_PEM
 *
 * Fluxo:
 *  1. billing_reserve_series_next_number (FOR UPDATE)
 *  2. Assina plaintext AGT com node:crypto createSign("RSA-SHA1")
 *  3. emit_fiscal_document_atomic (INSERT + last_hash)
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createHash, createSign } from "node:crypto";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type DocType = "FT" | "FR" | "NC" | "ND" | "RC" | "RE" | "FA";

type IssueBody = {
  school_id: string;
  doc_type: DocType;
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
  invoice_date?: string; // YYYY-MM-DD
  exemption_code?: string;
  exemption_reason?: string;
  payment_method?: string;
  payment_date?: string;
  settlement_amount?: number;
  original_invoice_id?: string | null;
  credit_reason?: string | null;
  currency?: string;
  change_returned?: number;
  excess_handled_as?: "change" | "advance" | null;
  advance_invoice_id?: string | null;
};

function corsJson(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizePrivateKeyPem(raw: string): string {
  let pem = raw.trim();
  if (!pem) return "";
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1).trim();
  }
  return pem.replace(/\\n/g, "\n").trim();
}

function loadAgtPrivateKey(): string {
  const raw =
    Deno.env.get("AGT_PRIVATE_KEY")?.trim() ||
    Deno.env.get("AGT_RSA_PRIVATE_KEY_PEM")?.trim() ||
    "";
  const pem = normalizePrivateKeyPem(raw);
  if (!pem || !/PRIVATE KEY/.test(pem)) {
    throw new Error(
      'Secret AGT_PRIVATE_KEY não configurada. Defina a chave PEM (PKCS#1 ou PKCS#8) em Project Settings → Edge Functions → Secrets.',
    );
  }
  return pem;
}

function formatMoneyDecimal(amount: number): string {
  return (Math.round((amount + Number.EPSILON) * 100) / 100).toFixed(2);
}

function formatSystemEntryDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatInvoiceDate(raw?: string): string {
  if (raw && /^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  return formatSystemEntryDate().slice(0, 10);
}

/** DocumentDate;SystemEntryDate;InvoiceNumber;GrossTotal;PreviousHash */
function buildAgtSigningPlaintext(input: {
  documentDate: string;
  systemEntryDate: string;
  invoiceNumber: string;
  grossTotal: number;
  previousHash: string;
}): string {
  return `${input.documentDate};${input.systemEntryDate};${input.invoiceNumber};${formatMoneyDecimal(input.grossTotal)};${(input.previousHash || "").trim()}`;
}

function signPlaintextRSA_SHA1(plaintext: string, privateKeyPem: string): string {
  const signer = createSign("RSA-SHA1");
  signer.update(plaintext, "utf8");
  signer.end();
  return signer.sign(privateKeyPem, "base64");
}

function extractHashControl(signatureBase64: string): string {
  const sig = signatureBase64.trim();
  if (sig.length < 31) {
    throw new Error(`Assinatura Base64 demasiado curta para extrair hash_control (${sig.length} chars).`);
  }
  return `${sig[0]}${sig[10]}${sig[20]}${sig[30]}`;
}

function sha1Hex(text: string): string {
  return createHash("sha1").update(text, "utf8").digest("hex");
}

function buildStructuredAgtQr(params: {
  nifEmissor: string;
  nifCliente: string;
  tipoDoc: string;
  dataYYYYMMDD: string;
  numDoc: string;
  hashControl: string;
  totalLiquido: number;
  totalIva: number;
  totalDocumento: number;
}): string {
  const data = params.dataYYYYMMDD.replace(/\D/g, "").slice(0, 8);
  return [
    `A:${params.nifEmissor.trim()}`,
    `B:${(params.nifCliente || "999999999").trim()}`,
    `C:AO`,
    `D:${params.tipoDoc.trim().toUpperCase()}`,
    `E:N`,
    `F:${data}`,
    `G:${params.numDoc.trim()}`,
    `H:${params.hashControl}`,
    `I1:${formatMoneyDecimal(params.totalLiquido)}`,
    `I2:${formatMoneyDecimal(params.totalIva)}`,
    `I3:${formatMoneyDecimal(params.totalDocumento)}`,
  ].join("*");
}

/** QR FE v2.0 — URL oficial Quiosque AGT */
function buildFeV2QrUrl(nifEmissor: string, documentNo: string): string {
  return `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${encodeURIComponent(nifEmissor.trim())}&document=${encodeURIComponent(documentNo.trim())}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey =
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey) {
      return corsJson({ ok: false, error: "Variáveis Supabase em falta" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = serviceKey
      ? createClient(supabaseUrl, serviceKey)
      : userClient;

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return corsJson({ ok: false, error: "Não autenticado" }, 401);
    }

    let body: IssueBody;
    try {
      body = (await req.json()) as IssueBody;
    } catch {
      return corsJson({ ok: false, error: "JSON inválido" }, 400);
    }

    const docType = String(body.doc_type || "").toUpperCase() as DocType;
    if (!["FT", "FR", "NC", "ND", "RC", "RE", "FA"].includes(docType)) {
      return corsJson({ ok: false, error: `doc_type inválido: ${body.doc_type}` }, 400);
    }
    if (!body.school_id) {
      return corsJson({ ok: false, error: "school_id obrigatório" }, 400);
    }
    const gross = Number(body.gross_total);
    if (!Number.isFinite(gross) || gross < 0) {
      return corsJson({ ok: false, error: "gross_total inválido" }, 400);
    }

    const privateKeyPem = loadAgtPrivateKey();

    // DEFAULT → RPC resolve_default_fiscal_series_code (ex.: FR2026); EDK legado só se já emitiu
    const seriesCode = (body.series_code || "DEFAULT").trim().toUpperCase() || "DEFAULT";
    const invoiceDate = formatInvoiceDate(body.invoice_date);
    const fiscalYear = body.fiscal_year || Number(invoiceDate.slice(0, 4));
    const issuedAt = new Date();
    const systemEntry = formatSystemEntryDate(issuedAt);
    const net = Number.isFinite(Number(body.net_total)) ? Number(body.net_total) : gross;
    const tax = Number.isFinite(Number(body.tax_payable)) ? Number(body.tax_payable) : 0;
    const clienteNif = (body.cliente_nif || "999999999").trim() || "999999999";
    const clienteNome =
      clienteNif === "999999999"
        ? body.cliente_nome?.trim() || "Consumidor Final"
        : body.cliente_nome?.trim() || "Cliente";

    // Escola (NIF + FE v2)
    const { data: school, error: schoolErr } = await admin
      .from("schools")
      .select("id, nif, name, agt_fe_enabled, agt_encrypted_private_key")
      .eq("id", body.school_id)
      .maybeSingle();
    if (schoolErr || !school) {
      return corsJson({ ok: false, error: schoolErr?.message || "Escola não encontrada" }, 404);
    }
    const schoolNif = (school.nif as string | null)?.trim() || "5000000000";
    const feV2 =
      Boolean((school as { agt_fe_enabled?: boolean }).agt_fe_enabled) &&
      Boolean((school as { agt_encrypted_private_key?: string | null }).agt_encrypted_private_key);

    // 1) Reservar sequência — série AGT oficial se FE v2 activo
    let reserved: Record<string, unknown> | null = null;
    if (feV2) {
      const { data: reserveRows, error: reserveErr } = await admin.rpc(
        "billing_reserve_agt_series_next_number",
        {
          _school_id: body.school_id,
          _doc_type: docType,
          _fiscal_year: fiscalYear,
          _document_date: invoiceDate,
        },
      );
      if (reserveErr) {
        return corsJson(
          {
            ok: false,
            error: `Reserva série AGT: ${reserveErr.message}. Execute ensureYearSeries / solicitarSerie primeiro.`,
          },
          400,
        );
      }
      reserved = (Array.isArray(reserveRows) ? reserveRows[0] : reserveRows) as Record<
        string,
        unknown
      >;
    } else {
      const { data: reserveRows, error: reserveErr } = await userClient.rpc(
        "billing_reserve_series_next_number",
        {
          _school_id: body.school_id,
          _doc_type: docType,
          _series_code: seriesCode,
          _fiscal_year: fiscalYear,
          _document_date: invoiceDate,
        },
      );
      if (reserveErr) {
        return corsJson({ ok: false, error: `Reserva de série: ${reserveErr.message}` }, 400);
      }
      reserved = (Array.isArray(reserveRows) ? reserveRows[0] : reserveRows) as Record<
        string,
        unknown
      >;
    }
    if (!reserved?.doc_number || !reserved?.document_number_full) {
      return corsJson({ ok: false, error: "Falha ao reservar número de série" }, 500);
    }

    const docNumber = Number(reserved.doc_number);
    const documentNumber = String(reserved.document_number_full);
    const previousHash = String(reserved.previous_document_hash || "");
    const effectiveSeriesCode = String(reserved.series_code || reserved.agt_series_code || seriesCode);

    // 2) Assinatura RSA-SHA1 (legado SAF-T / hash_control) — mantida em paralelo com JWS v2
    const plaintext = buildAgtSigningPlaintext({
      documentDate: invoiceDate,
      systemEntryDate: systemEntry,
      invoiceNumber: documentNumber,
      grossTotal: gross,
      previousHash,
    });
    const signatureBase64 = signPlaintextRSA_SHA1(plaintext, privateKeyPem);
    const hashControl = extractHashControl(signatureBase64);
    const documentHash = sha1Hex(plaintext);

    const qrPayload = feV2
      ? buildFeV2QrUrl(schoolNif, documentNumber)
      : buildStructuredAgtQr({
          nifEmissor: schoolNif,
          nifCliente: clienteNif,
          tipoDoc: docType,
          dataYYYYMMDD: invoiceDate,
          numDoc: documentNumber,
          hashControl,
          totalLiquido: net,
          totalIva: tax,
          totalDocumento: gross,
        });

    const certNumber =
      Deno.env.get("AGT_SOFTWARE_VALIDATION_NUMBER")?.trim() ||
      Deno.env.get("AGT_CERTIFICATION_NUMBER")?.trim() ||
      "FE/496/AGT/2026";
    const softVersion = Deno.env.get("AGT_SOFTWARE_VERSION")?.trim() || "1.0.0";
    const certificationFooter = `${hashControl} - Processado por programa validado n.º ${certNumber} Edukamba v${softVersion}`;

    // 3) Persistência atómica
    const payload = {
      school_id: body.school_id,
      doc_type: docType,
      series_code: effectiveSeriesCode,
      fiscal_year: fiscalYear,
      doc_number: docNumber,
      document_number: documentNumber,
      invoice_date: invoiceDate,
      invoice_issued_at: issuedAt.toISOString(),
      payment_id: body.payment_id || null,
      student_id: body.student_id || null,
      parent_profile_id: body.parent_profile_id || null,
      enrollment_fee_id: body.enrollment_fee_id || null,
      cliente_nome: clienteNome,
      cliente_nif: clienteNif,
      gross_total: gross,
      net_total: net,
      tax_payable: tax,
      currency: body.currency || "AOA",
      line_description: body.line_description || "Serviços escolares",
      exemption_code: body.exemption_code || (tax > 0 ? null : "M11"),
      exemption_reason:
        body.exemption_reason || (tax > 0 ? null : "Isenção no domínio da educação"),
      payment_method: body.payment_method || null,
      payment_date: body.payment_date || (docType === "FR" || docType === "RC" || docType === "RE" || docType === "FA" ? invoiceDate : null),
      settlement_amount:
        body.settlement_amount ?? (docType === "FR" || docType === "RC" || docType === "RE" || docType === "FA" ? gross : 0),
      original_invoice_id: body.original_invoice_id || null,
      credit_reason: body.credit_reason || null,
      change_returned: body.change_returned ?? 0,
      excess_handled_as: body.excess_handled_as || null,
      advance_invoice_id: body.advance_invoice_id || null,
      agt_signing_plaintext: plaintext,
      digital_signature_sha1_b64: signatureBase64,
      document_hash: documentHash,
      previous_document_hash: previousHash || null,
      hash_control: hashControl,
      qr_code_payload: qrPayload,
      invoice_status: "N",
    };

    const { data: atomic, error: atomicErr } = await userClient.rpc("emit_fiscal_document_atomic", {
      _payload: payload,
    });
    if (atomicErr) {
      return corsJson({ ok: false, error: `Persistência atómica: ${atomicErr.message}` }, 400);
    }

    const result = atomic as Record<string, unknown>;
    const invoiceId = String(result.invoice_id || result.id || "");

    if (feV2 && invoiceId) {
      await admin
        .from("invoices")
        .update({ agt_sync_status: "PENDING_SUBMIT" })
        .eq("id", invoiceId);
    }

    // 4) FE v2 — submeter à AGT (registarFactura) de forma best-effort
    let agtSubmit: Record<string, unknown> | null = null;
    if (feV2 && invoiceId && serviceKey) {
      try {
        const submitRes = await fetch(`${supabaseUrl}/functions/v1/agt-electronic-billing`, {
          method: "POST",
          headers: {
            Authorization: authHeader,
            apikey: anonKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "registarFactura",
            school_id: body.school_id,
            invoice_ids: [invoiceId],
          }),
        });
        agtSubmit = (await submitRes.json()) as Record<string, unknown>;
      } catch (submitErr) {
        console.error("[issue-fiscal-document] agt submit", submitErr);
        agtSubmit = {
          ok: false,
          error: submitErr instanceof Error ? submitErr.message : String(submitErr),
        };
      }
    }

    return corsJson({
      ok: true,
      ...result,
      certification_footer: certificationFooter,
      school_nif: schoolNif,
      school_name: school.name,
      fe_v2: feV2,
      agt_submit: agtSubmit,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[issue-fiscal-document]", msg);
    return corsJson({ ok: false, error: msg }, 500);
  }
});

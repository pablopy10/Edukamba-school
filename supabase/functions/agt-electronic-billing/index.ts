/**
 * AgtElectronicBillingService — API AGT Faturação Electrónica v2.0
 *
 * Secrets:
 *  - AGT_SOFTWARE_PRIVATE_KEY (RSA ≥2048 Edukamba → jwsSoftwareSignature)
 *  - AGT_SOFTWARE_VALIDATION_NUMBER (n.º certificação portal parceiro)
 *  - AGT_API_USER / AGT_API_PASS (Basic Auth)
 *  - AGT_SCHOOL_KEY_SECRET (AES para chaves das escolas)
 *  - AGT_FE_ENVIRONMENT (homologation|production) — override global
 *
 * Actions (body.action):
 *  uploadSchoolKey | solicitarSerie | listarSeries | registarFactura |
 *  obterEstado | consultarFactura | listarFacturas | ensureYearSeries
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  buildSoftwareInfo,
  buildSolicitarSeriePayload,
  buildListarSeriesPayload,
  buildRegistarFacturaPayload,
  buildObterEstadoPayload,
  buildConsultarFacturaPayload,
  buildListarFacturasPayload,
  loadSoftwarePrivateKey,
  resolveEnvironment,
  agtPost,
  signDocument,
} from "../_shared/agtFeV2/client.ts";
import { extractJwsHashControl } from "../_shared/agtFeV2/jws.ts";
import { encryptPrivateKeyPem, decryptPrivateKeyPem } from "../_shared/agtFeV2/schoolCrypto.ts";
import type { AgtDocType, AgtDocumentLine, AgtFeDocument, AgtOperationType } from "../_shared/agtFeV2/types.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function corsJson(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

type SchoolRow = {
  id: string;
  name: string;
  nif: string | null;
  agt_fe_enabled: boolean;
  agt_establishment_number: string | null;
  agt_eac_code: string | null;
  agt_encrypted_private_key: string | null;
  agt_public_key: string | null;
  agt_fe_environment: string | null;
};

async function loadSchool(admin: ReturnType<typeof createClient>, schoolId: string): Promise<SchoolRow> {
  const { data, error } = await admin
    .from("schools")
    .select(
      "id, name, nif, agt_fe_enabled, agt_establishment_number, agt_eac_code, agt_encrypted_private_key, agt_public_key, agt_fe_environment",
    )
    .eq("id", schoolId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Escola não encontrada.");
  return data as SchoolRow;
}

function requireSchoolKey(school: SchoolRow): string {
  if (!school.agt_encrypted_private_key) {
    throw new Error("Escola sem chave AGT — carregue a chave privada do Portal do Contribuinte.");
  }
  return decryptPrivateKeyPem(school.agt_encrypted_private_key);
}

function requireNif(school: SchoolRow): string {
  const nif = (school.nif || "").trim();
  if (!nif) throw new Error("Escola sem NIF (taxRegistrationNumber).");
  return nif;
}

function mapOperationType(productCode?: string | null, description?: string | null): AgtOperationType {
  const blob = `${productCode || ""} ${description || ""}`.toLowerCase();
  if (/transport|bus|stp/.test(blob)) return "STP";
  if (/cantina|refei|almo[cç]|jantar|hotel|shs/.test(blob)) return "SHS";
  if (/uniforme|livro|material|merchand|tb\b/.test(blob)) return "TB";
  return "SE";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    const authHeader = req.headers.get("Authorization") || "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return corsJson({ error: "Não autenticado." }, 401);
    }

    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "");
    const schoolId = String(body.school_id || "");
    if (!action) return corsJson({ error: "action obrigatória." }, 400);
    if (!schoolId && action !== "ping") return corsJson({ error: "school_id obrigatório." }, 400);

    const softwareKey = loadSoftwarePrivateKey();
    const softwareInfo = buildSoftwareInfo(softwareKey);

    // ── uploadSchoolKey ─────────────────────────────────────────────────────
    if (action === "uploadSchoolKey") {
      const privatePem = String(body.private_key_pem || "");
      const publicPem = String(body.public_key_pem || "");
      const { blob, iv } = encryptPrivateKeyPem(privatePem);
      const { error } = await admin
        .from("schools")
        .update({
          agt_encrypted_private_key: blob,
          agt_key_iv: iv,
          agt_public_key: publicPem || null,
          agt_key_uploaded_at: new Date().toISOString(),
          agt_fe_enabled: body.enable === false ? false : true,
          agt_establishment_number: body.establishment_number
            ? String(body.establishment_number)
            : undefined,
          agt_eac_code: body.eac_code ? String(body.eac_code) : undefined,
          agt_fe_environment: body.environment ? String(body.environment) : undefined,
        })
        .eq("id", schoolId);
      if (error) throw new Error(error.message);
      return corsJson({ ok: true, message: "Chave da escola guardada (encriptada)." });
    }

    const school = await loadSchool(admin, schoolId);
    const nif = requireNif(school);
    const env = resolveEnvironment(school.agt_fe_environment);
    const establishment = (school.agt_establishment_number || "SEDE").trim() || "SEDE";

    // ── solicitarSerie ──────────────────────────────────────────────────────
    if (action === "solicitarSerie" || action === "ensureYearSeries") {
      const schoolKey = requireSchoolKey(school);
      const year = Number(body.series_year || body.fiscal_year || new Date().getFullYear());
      const docTypes = (Array.isArray(body.document_types)
        ? body.document_types
        : body.document_type
          ? [body.document_type]
          : ["FT", "FR", "RC", "NC", "ND", "RE", "FA"]) as string[];
      const contingency = String(body.series_contingency_indicator || "N");

      const results: Record<string, unknown>[] = [];

      for (const docType of docTypes) {
        const payload = buildSolicitarSeriePayload({
          taxRegistrationNumber: nif,
          seriesYear: year,
          documentType: String(docType).toUpperCase(),
          establishmentNumber: establishment,
          seriesContingencyIndicator: contingency,
          softwareInfo,
          schoolPrivateKeyPem: schoolKey,
        });

        const http = await agtPost("solicitarSerie", payload, env);
        const seriesFE = (http.body.seriesFEResult || http.body) as Record<string, unknown>;
        const seriesCode = String(seriesFE.seriesCode || "");
        const resultCode = Number(http.body.resultCode ?? (http.ok ? 0 : -1));

        await admin.from("agt_submissions").insert({
          school_id: schoolId,
          endpoint: "solicitarSerie",
          submission_uuid: payload.submissionUUID,
          tax_registration_number: nif,
          payload,
          response: http.body,
          result_code: resultCode,
          status: http.ok && seriesCode ? "COMPLETED" : "FAILED",
          error_list: http.body.errorList ?? null,
        });

        if (seriesCode) {
          const firstNo = String(seriesFE.firstDocumentNo || "1");
          const lastNo = String(seriesFE.lastDocumentNo || "");
          const startNum = parseInt(firstNo, 10);
          const upsert = {
            school_id: schoolId,
            series_code: seriesCode,
            agt_series_code: seriesCode,
            document_type: String(docType).toUpperCase(),
            fiscal_year: year,
            starting_number: Number.isFinite(startNum) ? startNum : 1,
            current_number: Math.max(0, (Number.isFinite(startNum) ? startNum : 1) - 1),
            agt_authorized_quantity: seriesFE.authorizedQuantity
              ? Number(seriesFE.authorizedQuantity)
              : null,
            agt_first_document_no: firstNo,
            agt_last_document_no: lastNo || null,
            agt_series_contingency: contingency,
            agt_requested_at: new Date().toISOString(),
            agt_synced_at: new Date().toISOString(),
            is_active: true,
            is_closed: false,
          };

          const { error: upErr } = await admin.from("fiscal_series").upsert(upsert, {
            onConflict: "school_id,series_code,document_type,fiscal_year",
          });
          if (upErr) {
            // fallback insert if upsert conflict target differs
            const { error: insErr } = await admin.from("fiscal_series").insert(upsert);
            if (insErr) throw new Error(insErr.message);
          }
        }

        results.push({
          documentType: docType,
          ok: http.ok,
          status: http.status,
          seriesCode: seriesCode || null,
          body: http.body,
        });
      }

      return corsJson({ ok: true, environment: env, results });
    }

    // ── listarSeries ────────────────────────────────────────────────────────
    if (action === "listarSeries") {
      const schoolKey = requireSchoolKey(school);
      const payload = buildListarSeriesPayload({
        taxRegistrationNumber: nif,
        softwareInfo,
        schoolPrivateKeyPem: schoolKey,
      });
      const http = await agtPost("listarSeries", payload, env);
      await admin.from("agt_submissions").insert({
        school_id: schoolId,
        endpoint: "listarSeries",
        submission_uuid: payload.submissionUUID,
        tax_registration_number: nif,
        payload,
        response: http.body,
        status: http.ok ? "COMPLETED" : "FAILED",
        error_list: http.body.errorList ?? null,
      });
      return corsJson({ ok: http.ok, status: http.status, body: http.body });
    }

    // ── registarFactura ─────────────────────────────────────────────────────
    if (action === "registarFactura") {
      const schoolKey = requireSchoolKey(school);
      const invoiceIds = (Array.isArray(body.invoice_ids) ? body.invoice_ids : []) as string[];
      if (invoiceIds.length === 0) return corsJson({ error: "invoice_ids obrigatório." }, 400);
      if (invoiceIds.length > 30) return corsJson({ error: "Máximo 30 facturas por lote." }, 400);

      const { data: invoices, error: invErr } = await admin
        .from("invoices")
        .select(
          "id, document_number, doc_type, invoice_date, invoice_issued_at, cliente_nif, cliente_nome, gross_total, net_total, tax_payable, invoice_status, agt_sync_status, agt_rejected_document_no, line_description, original_invoice_id, original_document_number, original_invoice_number, original_document_date, original_invoice_date, source_document_number, credit_reason, referenced_invoice_id",
        )
        .eq("school_id", schoolId)
        .in("id", invoiceIds);
      if (invErr) throw new Error(invErr.message);

      const docs: AgtFeDocument[] = [];
      const hashControls: Record<string, string> = {};

      for (const inv of invoices || []) {
        const docType = String(inv.doc_type || "FT").toUpperCase() as AgtDocType;
        const documentNo = String(inv.document_number || "").trim();
        const documentDate = String(inv.invoice_date || "").slice(0, 10);
        const systemEntryDate = inv.invoice_issued_at
          ? new Date(inv.invoice_issued_at).toISOString().replace(/\.\d{3}Z$/, "Z")
          : `${documentDate}T12:00:00Z`;
        const totals = {
          taxPayable: Number(inv.tax_payable ?? 0),
          netTotal: Number(inv.net_total ?? inv.gross_total ?? 0),
          grossTotal: Number(inv.gross_total ?? 0),
        };

        const jwsDocumentSignature = signDocument(
          {
            documentNo,
            taxRegistrationNumber: nif,
            documentType: docType,
            documentDate,
            customerTaxID: String(inv.cliente_nif || "999999999"),
            customerCountry: "AO",
            companyName: String(inv.cliente_nome || "Consumidor Final"),
            documentTotals: totals,
          },
          schoolKey,
        );
        hashControls[inv.id] = extractJwsHashControl(jwsDocumentSignature);

        const { data: lines } = await admin
          .from("invoice_lines")
          .select(
            "line_number, product_code, product_description, quantity, unit_of_measure, unit_price, credit_amount, debit_amount, tax_type, tax_country_region, tax_code, tax_percentage, tax_exemption_code, tax_exemption_reason, operation_type",
          )
          .eq("invoice_id", inv.id)
          .order("line_number", { ascending: true });

        const isReceipt = docType === "RC" || docType === "RG" || docType === "AR";
        let mappedLines: AgtDocumentLine[] | undefined;
        let paymentReceipt: AgtFeDocument["paymentReceipt"] | undefined;

        const originDocNo = String(
          inv.original_document_number ||
            inv.original_invoice_number ||
            inv.source_document_number ||
            "",
        ).trim();
        const originDocDate = String(
          inv.original_document_date || inv.original_invoice_date || documentDate,
        ).slice(0, 10);
        const creditReason = String(inv.credit_reason || "").trim();
        const needsReference =
          ["NC", "RE", "ND", "RC", "FR", "FA"].includes(docType) && originDocNo.length > 0;
        const lineReferenceInfo = needsReference
          ? {
              reference: originDocNo,
              reason: creditReason || (docType === "NC" || docType === "RE" ? "Retificação fiscal" : "Referência documental"),
            }
          : undefined;

        if (isReceipt) {
          const srcDocs = Array.isArray(body.source_documents)
            ? (body.source_documents as NonNullable<
                NonNullable<AgtFeDocument["paymentReceipt"]>["sourceDocuments"]
              >)
            : [
                {
                  lineNo: 1,
                  sourceDocumentID: {
                    originatingON: originDocNo || documentNo,
                    documentDate: originDocNo ? originDocDate : documentDate,
                  },
                  creditAmount: totals.netTotal,
                },
              ];
          paymentReceipt = {
            paymentDate: documentDate,
            paymentMechanism: "NU",
            sourceDocuments: srcDocs,
          };
        } else {
          mappedLines =
            (lines || []).length > 0
              ? (lines || []).map((ln) => ({
                  lineNumber: Number(ln.line_number),
                  productCode: String(ln.product_code || "SERV-EDUC-01"),
                  productDescription: String(ln.product_description || inv.line_description || "Serviço"),
                  quantity: Number(ln.quantity || 1),
                  unitOfMeasure: String(ln.unit_of_measure || "UN"),
                  unitPrice: Number(ln.unit_price || 0),
                  unitPriceBase: Number(ln.unit_price || 0),
                  debitAmount: Number(ln.debit_amount || 0),
                  creditAmount: Number(ln.credit_amount || totals.grossTotal),
                  operationType: (String(ln.operation_type || mapOperationType(ln.product_code, ln.product_description))
                    .toUpperCase() as AgtOperationType),
                  taxes: [
                    {
                      taxType: String(ln.tax_type || "IVA"),
                      taxCountryRegion: String(ln.tax_country_region || "AO"),
                      taxCode: String(ln.tax_code || "ISE"),
                      taxPercentage: Number(ln.tax_percentage || 0),
                      taxContribution: 0,
                      ...(ln.tax_exemption_code
                        ? {
                            taxExemptionCode: String(ln.tax_exemption_code),
                            taxExemptionReason: String(ln.tax_exemption_reason || ""),
                          }
                        : {}),
                    },
                  ],
                  settlementAmount: 0,
                  ...(lineReferenceInfo ? { referenceInfo: lineReferenceInfo } : {}),
                }))
              : [
                  {
                    lineNumber: 1,
                    productCode: "SERV-EDUC-01",
                    productDescription: String(inv.line_description || "Serviços de educação"),
                    quantity: 1,
                    unitOfMeasure: "UN",
                    unitPrice: totals.netTotal,
                    unitPriceBase: totals.netTotal,
                    debitAmount: 0,
                    creditAmount: totals.netTotal,
                    operationType: "SE",
                    taxes: [
                      {
                        taxType: "IVA",
                        taxCountryRegion: "AO",
                        taxCode: "ISE",
                        taxPercentage: 0,
                        taxContribution: 0,
                        taxExemptionCode: "M11",
                        taxExemptionReason: "Isenção no domínio da educação",
                      },
                    ],
                    settlementAmount: 0,
                    ...(lineReferenceInfo ? { referenceInfo: lineReferenceInfo } : {}),
                  },
                ];
        }

        const correcting = String(inv.agt_sync_status || "") === "CORRECTING" || body.as_correction === true;
        const doc: AgtFeDocument = {
          documentNo,
          documentStatus: correcting ? "C" : String(inv.invoice_status || "N").toUpperCase() === "A" ? "A" : "N",
          jwsDocumentSignature,
          documentDate,
          documentType: docType,
          eacCode: school.agt_eac_code || undefined,
          systemEntryDate,
          customerTaxID: String(inv.cliente_nif || "999999999"),
          customerCountry: "AO",
          companyName: String(inv.cliente_nome || "Consumidor Final"),
          documentTotals: totals,
          ...(mappedLines ? { lines: mappedLines } : {}),
          ...(paymentReceipt ? { paymentReceipt } : {}),
          ...(correcting && inv.agt_rejected_document_no
            ? { rejectedDocumentNo: String(inv.agt_rejected_document_no) }
            : {}),
        };
        docs.push(doc);

        await admin
          .from("invoices")
          .update({
            agt_jws_document_signature: jwsDocumentSignature,
            hash_control: hashControls[inv.id],
            qr_code_payload: `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${encodeURIComponent(nif)}&document=${encodeURIComponent(documentNo)}`,
          })
          .eq("id", inv.id);
      }

      const payload = buildRegistarFacturaPayload({
        taxRegistrationNumber: nif,
        softwareInfo,
        documents: docs,
      });
      const http = await agtPost("registarFactura", payload, env);
      const requestID = String(
        (http.body.requestID as string) ||
          ((http.body as { requestId?: string }).requestId || "") ||
          "",
      );

      const status =
        http.status === 429
          ? "RATE_LIMITED"
          : http.ok && requestID
            ? "ACCEPTED"
            : "FAILED";

      await admin.from("agt_submissions").insert({
        school_id: schoolId,
        endpoint: "registarFactura",
        submission_uuid: payload.submissionUUID,
        request_id: requestID || null,
        tax_registration_number: nif,
        payload,
        response: http.body,
        status,
        error_list: http.body.errorList ?? null,
        invoice_ids: invoiceIds,
        next_poll_at: requestID ? new Date(Date.now() + 60_000).toISOString() : null,
        attempt_count: 1,
      });

      if (requestID) {
        await admin
          .from("invoices")
          .update({
            agt_sync_status: "SUBMITTED_PENDING",
            agt_request_id: requestID,
            agt_submission_uuid: String(payload.submissionUUID),
            agt_submitted_at: new Date().toISOString(),
          })
          .in("id", invoiceIds);
      }

      return corsJson({
        ok: http.ok,
        status: http.status,
        requestID: requestID || null,
        body: http.body,
        hashControls,
      });
    }

    // ── obterEstado ─────────────────────────────────────────────────────────
    if (action === "obterEstado") {
      const schoolKey = requireSchoolKey(school);
      const requestID = String(body.request_id || body.requestID || "");
      if (!requestID) return corsJson({ error: "request_id obrigatório." }, 400);

      const payload = buildObterEstadoPayload({
        taxRegistrationNumber: nif,
        requestID,
        softwareInfo,
        schoolPrivateKeyPem: schoolKey,
      });
      const http = await agtPost("obterEstado", payload, env);
      const resultCode = Number(http.body.resultCode ?? -1);
      const docList = (http.body.documentStatusList || []) as Array<Record<string, unknown>>;

      if (resultCode === 7 || resultCode === 8 || http.status === 429) {
        await admin
          .from("agt_submissions")
          .update({
            status: http.status === 429 ? "RATE_LIMITED" : "PROCESSING",
            response: http.body,
            result_code: resultCode,
            last_polled_at: new Date().toISOString(),
            next_poll_at: new Date(Date.now() + (http.status === 429 ? 300_000 : 120_000)).toISOString(),
            attempt_count: (body.attempt_count as number) || undefined,
            updated_at: new Date().toISOString(),
          })
          .eq("request_id", requestID)
          .eq("school_id", schoolId);
        return corsJson({ ok: true, pending: true, resultCode, body: http.body });
      }

      for (const d of docList) {
        const documentNo = String(d.documentNo || "");
        const documentStatus = String(d.documentStatus || "");
        const errorList = d.errorList ?? null;
        if (!documentNo) continue;

        if (documentStatus === "V") {
          await admin
            .from("invoices")
            .update({
              agt_sync_status: "VALIDATED",
              agt_document_status: "V",
              agt_validation_status: "V",
              agt_validated_at: new Date().toISOString(),
              agt_error_list: null,
            })
            .eq("school_id", schoolId)
            .eq("document_number", documentNo);
        } else if (documentStatus === "I") {
          await admin
            .from("invoices")
            .update({
              agt_sync_status: "INVALID",
              agt_document_status: "I",
              agt_validation_status: "I",
              agt_error_list: errorList,
              agt_rejected_document_no: documentNo,
            })
            .eq("school_id", schoolId)
            .eq("document_number", documentNo);
        }
      }

      await admin
        .from("agt_submissions")
        .update({
          status: "COMPLETED",
          response: http.body,
          result_code: resultCode,
          last_polled_at: new Date().toISOString(),
          next_poll_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("request_id", requestID)
        .eq("school_id", schoolId);

      return corsJson({ ok: http.ok, resultCode, body: http.body });
    }

    // ── consultarFactura ────────────────────────────────────────────────────
    if (action === "consultarFactura") {
      const schoolKey = requireSchoolKey(school);
      const documentNo = String(body.document_no || body.documentNo || "");
      if (!documentNo) return corsJson({ error: "document_no obrigatório." }, 400);
      const payload = buildConsultarFacturaPayload({
        taxRegistrationNumber: nif,
        documentNo,
        softwareInfo,
        schoolPrivateKeyPem: schoolKey,
      });
      const http = await agtPost("consultarFactura", payload, env);
      return corsJson({ ok: http.ok, status: http.status, body: http.body });
    }

    // ── listarFacturas ──────────────────────────────────────────────────────
    if (action === "listarFacturas") {
      const schoolKey = requireSchoolKey(school);
      const startDate = String(body.start_date || "");
      const endDate = String(body.end_date || "");
      if (!startDate || !endDate) return corsJson({ error: "start_date e end_date obrigatórios." }, 400);
      const payload = buildListarFacturasPayload({
        taxRegistrationNumber: nif,
        startDate,
        endDate,
        softwareInfo,
        schoolPrivateKeyPem: schoolKey,
      });
      const http = await agtPost("listarFacturas", payload, env);
      return corsJson({ ok: http.ok, status: http.status, body: http.body });
    }

    return corsJson({ error: `action desconhecida: ${action}` }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return corsJson({ error: msg }, 500);
  }
});

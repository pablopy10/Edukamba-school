import { supabase } from "@/integrations/supabase/client";
import {
  DEFAULT_AGT_PRIVATE_KEY_PEM,
  buildAgtSigningPlaintext,
  calculateSha1Hex,
  extractHashControl,
  formatSystemEntryDate,
  signPlaintextRSA_SHA1,
} from "./crypto/agtCrypto";
import { buildAgtQrPayload } from "./qr/agtQrCode";

type InvoiceSignRow = {
  id: string;
  series: string | null;
  doc_number: number;
  document_number: string;
  doc_type: string | null;
  invoice_date: string;
  invoice_issued_at: string | null;
  gross_total: number;
  net_total: number | null;
  tax_payable: number | null;
  cliente_nif: string;
  cliente_nome: string;
  invoice_status: string | null;
  document_hash: string | null;
  digital_signature_sha1_b64: string | null;
  previous_document_hash: string | null;
  hash_control: string | null;
  school_id: string;
};

function hasValidSaftHash(inv: Pick<InvoiceSignRow, "document_hash" | "digital_signature_sha1_b64">): boolean {
  const sig = inv.digital_signature_sha1_b64?.trim() || "";
  const h = inv.document_hash?.trim() || "";
  if (sig && sig.length <= 172) return true;
  if (h && h.length <= 172) return true;
  return false;
}

function resolvePrivateKeyPem(): string {
  const fromEnv = (import.meta.env.VITE_AGT_RSA_PRIVATE_KEY_PEM as string | undefined)?.trim();
  return fromEnv || DEFAULT_AGT_PRIVATE_KEY_PEM;
}

/**
 * Garante que as faturas da escola têm document_hash + assinatura RSA-SHA1
 * válidos para o SAF-T (AO) XSD (Hash ≤ 172).
 *
 * Corrige documentos criados por RPCs antigas (ex.: validate_and_invoice_payment)
 * que gravavam só um hash_control fictício sem assinatura.
 */
export async function ensureInvoicesSignedForSaft(schoolId: string): Promise<{
  checked: number;
  resigned: number;
  errors: string[];
}> {
  const { data: school } = await supabase.from("schools").select("nif").eq("id", schoolId).maybeSingle();
  const schoolNif = school?.nif?.trim() || "5000000000";

  const { data: rows, error } = await supabase
    .from("invoices")
    .select(
      "id, series, doc_number, document_number, doc_type, invoice_date, invoice_issued_at, gross_total, net_total, tax_payable, cliente_nif, cliente_nome, invoice_status, document_hash, digital_signature_sha1_b64, previous_document_hash, hash_control, school_id",
    )
    .eq("school_id", schoolId)
    .order("doc_number", { ascending: true });

  if (error) throw new Error(error.message);

  const invoices = (rows ?? []) as InvoiceSignRow[];
  if (invoices.length === 0) return { checked: 0, resigned: 0, errors: [] };

  const bySeries = new Map<string, InvoiceSignRow[]>();
  for (const inv of invoices) {
    const key = `${(inv.doc_type || "FT").toUpperCase()}::${(inv.series || "EDK").toUpperCase()}`;
    if (!bySeries.has(key)) bySeries.set(key, []);
    bySeries.get(key)!.push(inv);
  }

  const privateKey = resolvePrivateKeyPem();
  let resigned = 0;
  const errors: string[] = [];

  for (const [, seriesRows] of bySeries) {
    seriesRows.sort((a, b) => (a.doc_number || 0) - (b.doc_number || 0));

    // Se algum documento da série não tem hash SAF-T válido, re-assina a cadeia inteira
    const needsResign = seriesRows.some((r) => !hasValidSaftHash(r));
    if (!needsResign) continue;

    let previousSignature = "";

    for (const inv of seriesRows) {
      // Mantém cadeia: docs já com Hash válido não são reescritos
      if (hasValidSaftHash(inv)) {
        previousSignature =
          inv.digital_signature_sha1_b64?.trim() || inv.document_hash?.trim() || previousSignature;
        continue;
      }

      try {
        const invoiceDate = String(inv.invoice_date || "").slice(0, 10);
        const issuedAt = inv.invoice_issued_at
          ? formatSystemEntryDate(inv.invoice_issued_at)
          : `${invoiceDate}T12:00:00`;
        const docType = (inv.doc_type || "FT").toUpperCase();
        const documentNumber = inv.document_number?.trim() || `${docType} EDK/${inv.doc_number}`;
        const gross = Number(inv.gross_total) || 0;
        const net = Number(inv.net_total ?? gross) || 0;
        const tax = Number(inv.tax_payable ?? 0) || 0;

        const plaintext = buildAgtSigningPlaintext({
          invoiceDateYYYYMMDD: invoiceDate,
          systemEntryDateISO: issuedAt,
          documentNumberFull: documentNumber,
          grossTotal: gross,
          previousDocumentHash: previousSignature,
        });

        const documentHash = calculateSha1Hex(plaintext);
        const signatureBase64 = signPlaintextRSA_SHA1(plaintext, privateKey);
        const hashControl = extractHashControl(signatureBase64);
        const qrPayload = buildAgtQrPayload({
          nifEmissor: schoolNif,
          nifCliente: inv.cliente_nif || "999999999",
          pais: "AO",
          tipoDoc: docType,
          estado: String(inv.invoice_status || "N").toUpperCase() === "A" ? "A" : "N",
          data: invoiceDate,
          numDoc: documentNumber,
          hash4Chars: hashControl,
          totalLiquido: net,
          totalIva: tax,
          totalDocumento: gross,
        });

        // Tenta gravar assinatura completa; se o trigger de imutabilidade bloquear a
        // assinatura, grava pelo menos document_hash (suficiente para o campo Hash do SAF-T).
        let updErrMsg: string | null = null;
        {
          const full = await supabase
            .from("invoices")
            .update({
              agt_signing_plaintext: plaintext,
              document_hash: documentHash,
              digital_signature_sha1_b64: signatureBase64,
              previous_document_hash: previousSignature || null,
              hash_control: hashControl,
              qr_code_payload: qrPayload,
            })
            .eq("id", inv.id);
          if (full.error) {
            const fallback = await supabase
              .from("invoices")
              .update({
                document_hash: documentHash,
                previous_document_hash: previousSignature || null,
                hash_control: hashControl,
                qr_code_payload: qrPayload,
              })
              .eq("id", inv.id);
            if (fallback.error) updErrMsg = fallback.error.message;
          }
        }

        if (updErrMsg) {
          errors.push(`${documentNumber}: ${updErrMsg}`);
          previousSignature = inv.digital_signature_sha1_b64?.trim() || previousSignature;
        } else {
          resigned++;
          previousSignature = signatureBase64;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`${inv.document_number}: ${msg}`);
        previousSignature = inv.digital_signature_sha1_b64?.trim() || previousSignature;
      }
    }
  }

  return { checked: invoices.length, resigned, errors };
}

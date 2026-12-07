/**
 * AgtElectronicBillingService — cliente Node para a API AGT FE Schema v2.0 (JWS RS256).
 * Espelha as acções da Edge Function `agt-electronic-billing` para testes de homologação.
 */
import { createPrivateKey, createSign, randomUUID } from "node:crypto";

export type AgtFeEnvironment = "homologation" | "production";

export const AGT_FE_BASE_URLS: Record<AgtFeEnvironment, string> = {
  homologation: "https://sifphml.minfin.gov.ao/sigt/fe/v1",
  production: "https://sifp.minfin.gov.ao/sigt/fe/v1",
};

export const EDUKAMBA_SOFTWARE = {
  productId: "Edukamba",
  productVersion: "1.0.0",
  productCompanyName: "PJ AB- SERVICOS LDA",
  productCompanyTaxId: "5480041924",
  certificateNumber: "FE/496/AGT/2026",
} as const;

export type SoftwareInfoDetail = {
  productId: string;
  productVersion: string;
  softwareValidationNumber: string;
  signatureVersion?: number;
};

export type SoftwareInfo = {
  softwareInfoDetail: SoftwareInfoDetail;
  jwsSoftwareSignature: string;
};

export type DocumentTotals = {
  taxPayable: number;
  netTotal: number;
  grossTotal: number;
};

export type AgtTaxLine = {
  taxType: string;
  taxCountryRegion: string;
  taxCode: string;
  taxPercentage: number;
  taxContribution: number;
  taxExemptionCode?: string;
  taxExemptionReason?: string;
};

export type AgtReferenceInfo = {
  reference: string;
  reason?: string;
  referenceItemLineNo?: number;
};

export type AgtDocumentLine = {
  lineNumber: number;
  productCode: string;
  productDescription: string;
  quantity: number;
  unitOfMeasure: string;
  unitPrice: number;
  unitPriceBase: number;
  /** NC usa debitAmount; documentos normais usam creditAmount (mutuamente exclusivos). */
  debitAmount?: number;
  creditAmount?: number;
  operationType: string;
  taxes: AgtTaxLine[];
  settlementAmount?: number;
  referenceInfo?: AgtReferenceInfo;
};

export type AgtWithholdingTax = {
  withholdingTaxType: string;
  withholdingTaxDescription?: string;
  withholdingTaxAmount: number;
};

/** Estrutura oficial paymentReceipt (AR / RC / RG) — Schema FE v2.0 */
export type AgtPaymentReceipt = {
  paymentRefNo?: string;
  paymentDate?: string;
  paymentMechanism?: string;
  sourceDocuments: Array<{
    lineNo: number;
    sourceDocumentID: {
      originatingON: string;
      documentDate: string;
    };
    debitAmount?: number;
    creditAmount?: number;
  }>;
};

export type AgtFeDocument = {
  documentNo: string;
  documentStatus: "N" | "A" | "C";
  jwsDocumentSignature: string;
  documentDate: string;
  documentType: string;
  eacCode?: string;
  systemEntryDate: string;
  customerTaxID: string;
  customerCountry: string;
  companyName: string;
  lines?: AgtDocumentLine[];
  paymentReceipt?: AgtPaymentReceipt;
  documentTotals: DocumentTotals;
  rejectedDocumentNo?: string;
  withholdingTaxList?: AgtWithholdingTax[];
};

export type AgtHttpResult = {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
  raw: string;
};

export type AgtElectronicBillingConfig = {
  environment?: AgtFeEnvironment;
  baseUrl?: string;
  apiUser: string;
  apiPass: string;
  taxRegistrationNumber: string;
  softwarePrivateKeyPem: string;
  schoolPrivateKeyPem: string;
  softwareValidationNumber?: string;
  establishmentNumber?: string;
  eacCode?: string;
};

function base64UrlEncode(data: Uint8Array | Buffer | string): string {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function normalizePrivateKeyPem(raw: string): string {
  let pem = (raw || "").trim();
  if (!pem) return "";
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1).trim();
  }
  return pem.replace(/\\n/g, "\n").trim();
}

export function signJwsRs256(payloadObject: Record<string, unknown>, privateKeyPem: string): string {
  const pem = normalizePrivateKeyPem(privateKeyPem);
  if (!pem || !/PRIVATE KEY/.test(pem)) {
    throw new Error("Chave privada PEM inválida para JWS RS256.");
  }
  const header = { alg: "RS256", typ: "JWT" };
  const headerB64 = base64UrlEncode(JSON.stringify(header));
  const payloadB64 = base64UrlEncode(JSON.stringify(payloadObject));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = createPrivateKey(pem);
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput, "utf8");
  signer.end();
  return `${signingInput}.${base64UrlEncode(signer.sign(key))}`;
}

export function isoTimestamp(d = new Date()): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export class AgtElectronicBillingService {
  readonly environment: AgtFeEnvironment;
  readonly baseUrl: string;
  readonly taxRegistrationNumber: string;
  readonly establishmentNumber: string;
  readonly eacCode?: string;
  private readonly apiUser: string;
  private readonly apiPass: string;
  private readonly softwarePrivateKeyPem: string;
  private readonly schoolPrivateKeyPem: string;
  private readonly softwareValidationNumber: string;
  private softwareInfoCache: SoftwareInfo | null = null;

  constructor(config: AgtElectronicBillingConfig) {
    this.environment = config.environment || "homologation";
    this.baseUrl = (config.baseUrl || AGT_FE_BASE_URLS[this.environment]).replace(/\/$/, "");
    this.apiUser = config.apiUser;
    this.apiPass = config.apiPass;
    this.taxRegistrationNumber = String(config.taxRegistrationNumber || "").trim();
    this.softwarePrivateKeyPem = normalizePrivateKeyPem(config.softwarePrivateKeyPem);
    this.schoolPrivateKeyPem = normalizePrivateKeyPem(config.schoolPrivateKeyPem);
    this.softwareValidationNumber =
      (config.softwareValidationNumber || "FE/496/AGT/2026").trim() || "FE/496/AGT/2026";
    this.establishmentNumber = (config.establishmentNumber || "SEDE").trim() || "SEDE";
    this.eacCode = config.eacCode?.trim() || undefined;

    if (!this.taxRegistrationNumber) throw new Error("taxRegistrationNumber (NIF emissor) obrigatório.");
    if (!this.apiUser || !this.apiPass) throw new Error("AGT_API_USER / AGT_API_PASS obrigatórios.");
    if (!this.softwarePrivateKeyPem) throw new Error("softwarePrivateKeyPem obrigatória.");
    if (!this.schoolPrivateKeyPem) throw new Error("schoolPrivateKeyPem obrigatória.");
  }

  getSoftwareInfo(): SoftwareInfo {
    if (this.softwareInfoCache) return this.softwareInfoCache;
    const detail: SoftwareInfoDetail = {
      productId: EDUKAMBA_SOFTWARE.productId,
      productVersion: EDUKAMBA_SOFTWARE.productVersion,
      softwareValidationNumber: this.softwareValidationNumber,
      signatureVersion: 1,
    };
    const jwsSoftwareSignature = signJwsRs256(
      {
        productId: detail.productId,
        productVersion: detail.productVersion,
        softwareValidationNumber: detail.softwareValidationNumber,
      },
      this.softwarePrivateKeyPem,
    );
    this.softwareInfoCache = { softwareInfoDetail: detail, jwsSoftwareSignature };
    return this.softwareInfoCache;
  }

  signDocument(fields: {
    documentNo: string;
    documentType: string;
    documentDate: string;
    customerTaxID: string;
    customerCountry: string;
    companyName: string;
    documentTotals: DocumentTotals;
  }): string {
    return signJwsRs256(
      {
        documentNo: fields.documentNo,
        taxRegistrationNumber: this.taxRegistrationNumber,
        documentType: fields.documentType,
        documentDate: fields.documentDate,
        customerTaxID: fields.customerTaxID,
        customerCountry: fields.customerCountry,
        companyName: fields.companyName,
        documentTotals: fields.documentTotals,
      },
      this.schoolPrivateKeyPem,
    );
  }

  buildSignedDocument(
    input: Omit<AgtFeDocument, "jwsDocumentSignature" | "eacCode"> & { eacCode?: string },
  ): AgtFeDocument {
    const jwsDocumentSignature = this.signDocument({
      documentNo: input.documentNo,
      documentType: input.documentType,
      documentDate: input.documentDate,
      customerTaxID: input.customerTaxID,
      customerCountry: input.customerCountry,
      companyName: input.companyName,
      documentTotals: input.documentTotals,
    });
    return {
      ...input,
      eacCode: input.eacCode ?? this.eacCode,
      jwsDocumentSignature,
    };
  }

  async post(endpoint: string, body: Record<string, unknown>): Promise<AgtHttpResult> {
    const url = `${this.baseUrl}/${endpoint.replace(/^\//, "")}`;
    const auth = Buffer.from(`${this.apiUser}:${this.apiPass}`, "utf8").toString("base64");
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    const raw = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      parsed = { raw };
    }
    return { ok: res.ok, status: res.status, body: parsed, raw };
  }

  async listarSeries(): Promise<AgtHttpResult> {
    const payload = {
      schemaVersion: "2.0",
      submissionUUID: randomUUID(),
      taxRegistrationNumber: this.taxRegistrationNumber,
      submissionTimeStamp: isoTimestamp(),
      softwareInfo: this.getSoftwareInfo(),
      jwsSignature: signJwsRs256(
        { taxRegistrationNumber: this.taxRegistrationNumber },
        this.schoolPrivateKeyPem,
      ),
    };
    return this.post("listarSeries", payload);
  }

  async solicitarSerie(input: {
    documentType: string;
    seriesYear?: number;
    establishmentNumber?: string;
    seriesContingencyIndicator?: string;
  }): Promise<AgtHttpResult> {
    const seriesYear = input.seriesYear ?? new Date().getFullYear();
    const documentType = String(input.documentType || "").toUpperCase();
    const establishmentNumber = input.establishmentNumber || this.establishmentNumber;
    const seriesContingencyIndicator = input.seriesContingencyIndicator || "N";
    const jwsSignature = signJwsRs256(
      {
        taxRegistrationNumber: this.taxRegistrationNumber,
        seriesYear: String(seriesYear),
        documentType,
        establishmentNumber,
        seriesContingencyIndicator,
      },
      this.schoolPrivateKeyPem,
    );
    const payload = {
      schemaVersion: "2.0",
      submissionUUID: randomUUID(),
      taxRegistrationNumber: this.taxRegistrationNumber,
      submissionTimeStamp: isoTimestamp(),
      softwareInfo: this.getSoftwareInfo(),
      seriesYear,
      documentType,
      establishmentNumber,
      seriesContingencyIndicator,
      jwsSignature,
    };
    return this.post("solicitarSerie", payload);
  }

  /**
   * Garante série activa para documentType no estabelecimento.
   * 1) listarSeries → procura match
   * 2) se não existir → solicitarSerie
   */
  async ensureSerie(input: {
    documentType: string;
    seriesYear?: number;
    establishmentNumber?: string;
  }): Promise<{
    seriesCode: string;
    firstDocumentNo: string;
    nextSequence: number;
    source: "listarSeries" | "solicitarSerie";
    listHttp: AgtHttpResult;
    requestHttp?: AgtHttpResult;
    rawSeries: Record<string, unknown>;
  }> {
    const documentType = String(input.documentType || "").toUpperCase();
    const seriesYear = input.seriesYear ?? new Date().getFullYear();
    const establishmentNumber = input.establishmentNumber || this.establishmentNumber;

    const listHttp = await this.listarSeries();
    const listed = extractSeriesList(listHttp.body).filter((s) => {
      const dt = String(s.documentType || s.docType || "").toUpperCase();
      const yr = Number(s.seriesYear || s.year || 0);
      const est = String(s.establishmentNumber || s.establishment || "SEDE").trim().toUpperCase();
      const status = String(s.seriesStatus || s.status || "A").toUpperCase();
      const active = !status || status === "A" || status === "ACTIVE" || status === "ATIVA";
      return dt === documentType && (yr === 0 || yr === seriesYear) && est === establishmentNumber.toUpperCase() && active;
    });

    if (listed.length > 0) {
      const raw = listed[0]!;
      const seriesCode = String(raw.seriesCode || raw.series || "").trim();
      const firstDocumentNo = String(raw.firstDocumentNo || raw.nextDocumentNo || "1").trim();
      const lastUsed = Number(raw.lastDocumentNo || raw.currentDocumentNo || 0);
      const start = parseSequence(firstDocumentNo);
      const nextSequence = Number.isFinite(lastUsed) && lastUsed >= start ? lastUsed + 1 : start;
      if (!seriesCode) throw new Error(`listarSeries devolveu série ${documentType} sem seriesCode.`);
      return {
        seriesCode,
        firstDocumentNo,
        nextSequence,
        source: "listarSeries",
        listHttp,
        rawSeries: raw,
      };
    }

    const requestHttp = await this.solicitarSerie({
      documentType,
      seriesYear,
      establishmentNumber,
    });
    const seriesFE = (requestHttp.body.seriesFEResult || requestHttp.body) as Record<string, unknown>;
    const seriesCode = String(seriesFE.seriesCode || "").trim();
    const firstDocumentNo = String(seriesFE.firstDocumentNo || "1").trim();
    if (!seriesCode) {
      throw new Error(
        `solicitarSerie(${documentType}) sem seriesCode. HTTP ${requestHttp.status}: ${requestHttp.raw.slice(0, 800)}`,
      );
    }
    return {
      seriesCode,
      firstDocumentNo,
      nextSequence: parseSequence(firstDocumentNo),
      source: "solicitarSerie",
      listHttp,
      requestHttp,
      rawSeries: seriesFE,
    };
  }

  /** Payload completo `registarFactura` Schema v2.0 (para colar no Portal do Parceiro). */
  buildRegistarFacturaPayload(documents: AgtFeDocument[]): Record<string, unknown> {
    if (!documents.length) throw new Error("documents[] vazio.");
    if (documents.length > 30) throw new Error("Máximo 30 documentos por registarFactura.");
    return {
      schemaVersion: "2.0",
      submissionUUID: randomUUID(),
      taxRegistrationNumber: this.taxRegistrationNumber,
      submissionTimeStamp: isoTimestamp(),
      softwareInfo: this.getSoftwareInfo(),
      numberOfEntries: documents.length,
      documents,
    };
  }

  async registarFactura(documents: AgtFeDocument[]): Promise<AgtHttpResult & { requestID: string | null }> {
    const payload = this.buildRegistarFacturaPayload(documents);
    const http = await this.post("registarFactura", payload);
    const requestID = String(
      (http.body.requestID as string) ||
        ((http.body as { requestId?: string }).requestId || "") ||
        "",
    ).trim();
    return { ...http, requestID: requestID || null };
  }

  async obterEstado(requestID: string): Promise<AgtHttpResult> {
    const id = String(requestID || "").trim();
    if (!id) throw new Error("requestID obrigatório.");
    const payload = {
      schemaVersion: "2.0",
      submissionUUID: randomUUID(),
      taxRegistrationNumber: this.taxRegistrationNumber,
      submissionTimeStamp: isoTimestamp(),
      softwareInfo: this.getSoftwareInfo(),
      requestID: id,
      jwsSignature: signJwsRs256(
        { taxRegistrationNumber: this.taxRegistrationNumber, requestID: id },
        this.schoolPrivateKeyPem,
      ),
    };
    return this.post("obterEstado", payload);
  }
}

function extractSeriesList(body: Record<string, unknown>): Record<string, unknown>[] {
  const candidates = [
    body.seriesList,
    body.seriesFEResult,
    body.series,
    (body.result as Record<string, unknown> | undefined)?.seriesList,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c as Record<string, unknown>[];
    if (c && typeof c === "object" && Array.isArray((c as { seriesList?: unknown[] }).seriesList)) {
      return (c as { seriesList: Record<string, unknown>[] }).seriesList;
    }
    if (c && typeof c === "object" && (c as { seriesCode?: string }).seriesCode) {
      return [c as Record<string, unknown>];
    }
  }
  return [];
}

function parseSequence(firstDocumentNo: string): number {
  const raw = String(firstDocumentNo || "1").trim();
  const slash = raw.lastIndexOf("/");
  const tail = slash >= 0 ? raw.slice(slash + 1) : raw;
  const n = parseInt(tail.replace(/\D/g, "") || "1", 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function formatDocumentNo(documentType: string, seriesCode: string, sequence: number): string {
  return `${documentType.toUpperCase()} ${seriesCode}/${sequence}`;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function printErrorList(label: string, body: Record<string, unknown>): void {
  const errors = (body.errorList || body.errors || []) as Array<Record<string, unknown>>;
  if (!Array.isArray(errors) || errors.length === 0) {
    console.log(`  [${label}] sem errorList`);
    return;
  }
  console.log(`  [${label}] errorList (${errors.length}):`);
  for (const err of errors) {
    const id = err.idError || err.code || err.id || "?";
    const desc = err.descriptionError || err.description || err.message || JSON.stringify(err);
    console.log(`    - ${id}: ${desc}`);
  }
}

export function summarizeDocumentStatuses(body: Record<string, unknown>): Array<{
  documentNo?: string;
  documentStatus?: string;
  errorList?: unknown[];
}> {
  const list = (body.documentStatusList || body.documents || []) as Array<Record<string, unknown>>;
  if (!Array.isArray(list)) return [];
  return list.map((d) => ({
    documentNo: d.documentNo ? String(d.documentNo) : undefined,
    documentStatus: d.documentStatus ? String(d.documentStatus) : undefined,
    errorList: Array.isArray(d.errorList) ? (d.errorList as unknown[]) : undefined,
  }));
}

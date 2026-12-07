import { signJwsRs256, normalizePrivateKeyPem } from "./jws.ts";
import {
  AGT_FE_BASE_URLS,
  EDUKAMBA_SOFTWARE,
  type AgtFeDocument,
  type AgtFeEnvironment,
  type SoftwareInfo,
  type SoftwareInfoDetail,
} from "./types.ts";

export function loadSoftwarePrivateKey(): string {
  const raw =
    Deno.env.get("AGT_SOFTWARE_PRIVATE_KEY")?.trim() ||
    Deno.env.get("AGT_PRIVATE_KEY")?.trim() ||
    "";
  const pem = normalizePrivateKeyPem(raw);
  if (!pem || !/PRIVATE KEY/.test(pem)) {
    throw new Error(
      "Secret AGT_SOFTWARE_PRIVATE_KEY em falta (RSA ≥2048 PEM para jwsSoftwareSignature).",
    );
  }
  return pem;
}

export function loadApiCredentials(): { user: string; pass: string } {
  const user = Deno.env.get("AGT_API_USER")?.trim() || "";
  const pass = Deno.env.get("AGT_API_PASS")?.trim() || "";
  if (!user || !pass) {
    throw new Error("Secrets AGT_API_USER / AGT_API_PASS em falta para Basic Auth AGT.");
  }
  return { user, pass };
}

export function resolveEnvironment(schoolEnv?: string | null): AgtFeEnvironment {
  const fromSchool = (schoolEnv || "").toLowerCase();
  if (fromSchool === "production" || fromSchool === "prod") return "production";
  const fromSecret = (Deno.env.get("AGT_FE_ENVIRONMENT") || "homologation").toLowerCase();
  if (fromSecret === "production" || fromSecret === "prod") return "production";
  return "homologation";
}

export function getSoftwareValidationNumber(): string {
  return (
    Deno.env.get("AGT_SOFTWARE_VALIDATION_NUMBER")?.trim() ||
    Deno.env.get("VITE_SAFT_SOFTWARE_VALIDATION_NUMBER")?.trim() ||
    "FE/496/AGT/2026"
  );
}

export function buildSoftwareInfoDetail(): SoftwareInfoDetail {
  return {
    productId: EDUKAMBA_SOFTWARE.productId,
    productVersion: EDUKAMBA_SOFTWARE.productVersion,
    softwareValidationNumber: getSoftwareValidationNumber(),
    signatureVersion: 1,
  };
}

export function buildSoftwareInfo(softwarePrivateKeyPem: string): SoftwareInfo {
  const detail = buildSoftwareInfoDetail();
  // Assina apenas os 3 campos oficiais (sem signatureVersion no JWS)
  const jwsSoftwareSignature = signJwsRs256(
    {
      productId: detail.productId,
      productVersion: detail.productVersion,
      softwareValidationNumber: detail.softwareValidationNumber,
    },
    softwarePrivateKeyPem,
  );
  return { softwareInfoDetail: detail, jwsSoftwareSignature };
}

export function isoTimestamp(d = new Date()): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function newSubmissionUuid(): string {
  return crypto.randomUUID();
}

export type AgtHttpResult = {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
  raw: string;
};

export async function agtPost(
  endpoint: string,
  body: Record<string, unknown>,
  env: AgtFeEnvironment,
): Promise<AgtHttpResult> {
  const { user, pass } = loadApiCredentials();
  const base = AGT_FE_BASE_URLS[env];
  const url = `${base}/${endpoint.replace(/^\//, "")}`;
  const auth = btoa(`${user}:${pass}`);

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

/** jwsSignature solicitarSerie */
export function signSolicitarSerie(
  fields: {
    taxRegistrationNumber: string;
    seriesYear: string | number;
    documentType: string;
    establishmentNumber: string;
    seriesContingencyIndicator: string;
  },
  schoolPrivateKeyPem: string,
): string {
  return signJwsRs256(
    {
      taxRegistrationNumber: fields.taxRegistrationNumber,
      seriesYear: String(fields.seriesYear),
      documentType: fields.documentType,
      establishmentNumber: fields.establishmentNumber,
      seriesContingencyIndicator: fields.seriesContingencyIndicator,
    },
    schoolPrivateKeyPem,
  );
}

/** jwsSignature listarSeries */
export function signListarSeries(taxRegistrationNumber: string, schoolPrivateKeyPem: string): string {
  return signJwsRs256({ taxRegistrationNumber }, schoolPrivateKeyPem);
}

/** jwsSignature obterEstado */
export function signObterEstado(
  taxRegistrationNumber: string,
  requestID: string,
  schoolPrivateKeyPem: string,
): string {
  return signJwsRs256({ taxRegistrationNumber, requestID }, schoolPrivateKeyPem);
}

/** jwsDocumentSignature */
export function signDocument(
  doc: {
    documentNo: string;
    taxRegistrationNumber: string;
    documentType: string;
    documentDate: string;
    customerTaxID: string;
    customerCountry: string;
    companyName: string;
    documentTotals: { taxPayable: number; netTotal: number; grossTotal: number };
  },
  schoolPrivateKeyPem: string,
): string {
  return signJwsRs256(
    {
      documentNo: doc.documentNo,
      taxRegistrationNumber: doc.taxRegistrationNumber,
      documentType: doc.documentType,
      documentDate: doc.documentDate,
      customerTaxID: doc.customerTaxID,
      customerCountry: doc.customerCountry,
      companyName: doc.companyName,
      documentTotals: doc.documentTotals,
    },
    schoolPrivateKeyPem,
  );
}

export function buildSolicitarSeriePayload(input: {
  taxRegistrationNumber: string;
  seriesYear: number;
  documentType: string;
  establishmentNumber: string;
  seriesContingencyIndicator?: string;
  softwareInfo: SoftwareInfo;
  schoolPrivateKeyPem: string;
}): Record<string, unknown> {
  const contingency = input.seriesContingencyIndicator || "N";
  const submissionUUID = newSubmissionUuid();
  const submissionTimeStamp = isoTimestamp();
  const jwsSignature = signSolicitarSerie(
    {
      taxRegistrationNumber: input.taxRegistrationNumber,
      seriesYear: input.seriesYear,
      documentType: input.documentType,
      establishmentNumber: input.establishmentNumber,
      seriesContingencyIndicator: contingency,
    },
    input.schoolPrivateKeyPem,
  );

  return {
    schemaVersion: "2.0",
    submissionUUID,
    taxRegistrationNumber: input.taxRegistrationNumber,
    submissionTimeStamp,
    softwareInfo: input.softwareInfo,
    seriesYear: input.seriesYear,
    documentType: input.documentType,
    establishmentNumber: input.establishmentNumber,
    seriesContingencyIndicator: contingency,
    jwsSignature,
  };
}

export function buildListarSeriesPayload(input: {
  taxRegistrationNumber: string;
  softwareInfo: SoftwareInfo;
  schoolPrivateKeyPem: string;
}): Record<string, unknown> {
  return {
    schemaVersion: "2.0",
    submissionUUID: newSubmissionUuid(),
    taxRegistrationNumber: input.taxRegistrationNumber,
    submissionTimeStamp: isoTimestamp(),
    softwareInfo: input.softwareInfo,
    jwsSignature: signListarSeries(input.taxRegistrationNumber, input.schoolPrivateKeyPem),
  };
}

export function buildRegistarFacturaPayload(input: {
  taxRegistrationNumber: string;
  softwareInfo: SoftwareInfo;
  documents: AgtFeDocument[];
}): Record<string, unknown> {
  if (input.documents.length === 0) throw new Error("documents[] vazio.");
  if (input.documents.length > 30) throw new Error("Máximo 30 documentos por registarFactura.");
  return {
    schemaVersion: "2.0",
    submissionUUID: newSubmissionUuid(),
    taxRegistrationNumber: input.taxRegistrationNumber,
    submissionTimeStamp: isoTimestamp(),
    softwareInfo: input.softwareInfo,
    numberOfEntries: input.documents.length,
    documents: input.documents,
  };
}

export function buildObterEstadoPayload(input: {
  taxRegistrationNumber: string;
  requestID: string;
  softwareInfo: SoftwareInfo;
  schoolPrivateKeyPem: string;
}): Record<string, unknown> {
  return {
    schemaVersion: "2.0",
    submissionUUID: newSubmissionUuid(),
    taxRegistrationNumber: input.taxRegistrationNumber,
    submissionTimeStamp: isoTimestamp(),
    softwareInfo: input.softwareInfo,
    requestID: input.requestID,
    jwsSignature: signObterEstado(input.taxRegistrationNumber, input.requestID, input.schoolPrivateKeyPem),
  };
}

export function buildConsultarFacturaPayload(input: {
  taxRegistrationNumber: string;
  documentNo: string;
  softwareInfo: SoftwareInfo;
  schoolPrivateKeyPem: string;
}): Record<string, unknown> {
  return {
    schemaVersion: "2.0",
    submissionUUID: newSubmissionUuid(),
    taxRegistrationNumber: input.taxRegistrationNumber,
    submissionTimeStamp: isoTimestamp(),
    softwareInfo: input.softwareInfo,
    documentNo: input.documentNo,
    jwsSignature: signJwsRs256(
      { taxRegistrationNumber: input.taxRegistrationNumber, documentNo: input.documentNo },
      input.schoolPrivateKeyPem,
    ),
  };
}

export function buildListarFacturasPayload(input: {
  taxRegistrationNumber: string;
  startDate: string;
  endDate: string;
  softwareInfo: SoftwareInfo;
  schoolPrivateKeyPem: string;
}): Record<string, unknown> {
  return {
    schemaVersion: "2.0",
    submissionUUID: newSubmissionUuid(),
    taxRegistrationNumber: input.taxRegistrationNumber,
    submissionTimeStamp: isoTimestamp(),
    softwareInfo: input.softwareInfo,
    startDate: input.startDate,
    endDate: input.endDate,
    jwsSignature: signJwsRs256(
      {
        taxRegistrationNumber: input.taxRegistrationNumber,
        startDate: input.startDate,
        endDate: input.endDate,
      },
      input.schoolPrivateKeyPem,
    ),
  };
}

/**
 * Dados oficiais da certificação AGT — Faturação Electrónica
 * Certificado: FE/496/AGT/2026 (07/12/2026)
 * Produtor: PJ AB- SERVICOS LDA · NIF 5480041924 · Software Edukamba v1.0.0
 */

export const AGT_SOFTWARE_CERTIFICATION = {
  productId: "Edukamba",
  productVersion: "1.0.0",
  productCompanyName: "PJ AB- SERVICOS LDA",
  productCompanyTaxId: "5480041924",
  /** Número completo do certificado (rodapé legal, Portal, FE) */
  certificateNumber: "FE/496/AGT/2026",
  /**
   * SoftwareValidationNumber SAF-T (AO) — XSD: `0` | `NNN/AGT/AAAA`
   * (sem o prefixo FE/)
   */
  softwareValidationNumberSaft: "496/AGT/2026",
  certificationDate: "2026-12-07",
  certificationDateLabel: "07/12/2026",
} as const;

/** Nº a imprimir no rodapé: «Processado por programa validado n.º …» */
export function getAgtCertificationNumber(): string {
  const fromEnv =
    (typeof import.meta !== "undefined" &&
      (import.meta as ImportMeta).env?.VITE_SAFT_SOFTWARE_VALIDATION_NUMBER) ||
    (typeof process !== "undefined" ? process.env?.AGT_SOFTWARE_VALIDATION_NUMBER : undefined) ||
    (typeof process !== "undefined" ? process.env?.VITE_SAFT_SOFTWARE_VALIDATION_NUMBER : undefined);
  const raw = String(fromEnv || "").trim();
  if (raw && raw !== "0") return raw;
  return AGT_SOFTWARE_CERTIFICATION.certificateNumber;
}

/** Valor canónico para SAF-T Header `SoftwareValidationNumber` */
export function getAgtSaftSoftwareValidationNumber(): string {
  const raw = getAgtCertificationNumber().trim();
  if (raw === "0") return "0";
  // FE/496/AGT/2026 → 496/AGT/2026
  const stripped = raw.replace(/^FE\//i, "");
  if (/^\d+\/AGT\/\d{4}$/.test(stripped)) return stripped;
  if (/^\d+\/AGT\/\d{4}$/.test(raw)) return raw;
  return AGT_SOFTWARE_CERTIFICATION.softwareValidationNumberSaft;
}

export function getAgtSoftwareVersion(): string {
  return AGT_SOFTWARE_CERTIFICATION.productVersion;
}

export function getAgtProductCompanyTaxId(): string {
  const fromEnv =
    (typeof import.meta !== "undefined" &&
      (import.meta as ImportMeta).env?.VITE_SAFT_PRODUCT_COMPANY_TAX_ID) ||
    (typeof process !== "undefined" ? process.env?.VITE_SAFT_PRODUCT_COMPANY_TAX_ID : undefined);
  const raw = String(fromEnv || "").trim();
  return raw || AGT_SOFTWARE_CERTIFICATION.productCompanyTaxId;
}

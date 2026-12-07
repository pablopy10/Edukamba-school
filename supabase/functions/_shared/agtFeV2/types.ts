export type AgtFeEnvironment = "homologation" | "production";

export type AgtDocType =
  | "FT"
  | "FR"
  | "RC"
  | "RG"
  | "NC"
  | "ND"
  | "FA"
  | "FG"
  | "GF"
  | "AC"
  | "AR"
  | "TV"
  | "RE"
  | "AF";

export type AgtOperationType =
  | "SE"
  | "SS"
  | "STP"
  | "SR"
  | "SIF"
  | "SHS"
  | "ST"
  | "SG"
  | "TB"
  | "AS"
  | "QT"
  | "RD";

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
  debitAmount?: number;
  creditAmount?: number;
  operationType: AgtOperationType;
  taxes: AgtTaxLine[];
  settlementAmount?: number;
  referenceInfo?: AgtReferenceInfo;
};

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
  documentType: AgtDocType;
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

/** Retenção na fonte (withHoldingTax) — Schema FE v2.0 */
export type AgtWithholdingTax = {
  withholdingTaxType: "IRT" | "II" | "IS" | "IVA" | "IP" | "IAC" | "OU" | "IRPC" | "IRPS" | "CFQA" | string;
  withholdingTaxDescription?: string;
  withholdingTaxAmount: number;
};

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
  certificationDate: "2026-12-07",
} as const;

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

export type AgtDocumentLine = {
  lineNumber: number;
  productCode: string;
  productDescription: string;
  quantity: number;
  unitOfMeasure: string;
  unitPrice: number;
  unitPriceBase: number;
  debitAmount: number;
  creditAmount: number;
  operationType: AgtOperationType;
  taxes: AgtTaxLine[];
  settlementAmount?: number;
};

export type AgtPaymentReceipt = {
  paymentRefNo?: string;
  paymentDate?: string;
  paymentMechanism?: string;
  sourceDocuments?: Array<{
    originatingON: string;
    invoiceDate: string;
    amount: number;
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
  withholdingTaxList?: unknown[];
};

export const AGT_FE_BASE_URLS: Record<AgtFeEnvironment, string> = {
  homologation: "https://sifphml.minfin.gov.ao/sigt/fe/v1",
  production: "https://sifp.minfin.gov.ao/sigt/fe/v1",
};

export const EDUKAMBA_SOFTWARE = {
  productId: "Edukamba",
  productVersion: "1.0.0",
} as const;

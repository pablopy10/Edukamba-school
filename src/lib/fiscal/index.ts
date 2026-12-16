/**
 * Módulo de Faturação e Certificação Fiscal AGT Angola — EduKamba
 *
 * Certificado AGT: FE/496/AGT/2026 (07/12/2026)
 * Produtor: PJ AB- SERVICOS LDA · NIF 5480041924 · Edukamba v1.0.0
 *
 * Implementa integralmente as normas fiscais angolanas:
 * - Decreto Presidencial n.º 292/18 (Certificação de Software de Faturação)
 * - Código do IVA de Angola (CIVA) - Artigo 12.º e tabela de isenções (M02, M04, M11, etc.)
 * - Especificações Técnicas SAF-T (AO) 1.01_01 e QR Code Oficial AGT
 */

export {
  AGT_SOFTWARE_CERTIFICATION,
  getAgtCertificationNumber,
  getAgtSaftSoftwareValidationNumber,
  getAgtSoftwareVersion,
  getAgtProductCompanyTaxId,
} from "./agtSoftwareCertification";

// Criptografia e Assinatura RSA-SHA1
export {
  getHashControl,
  extractHashControl,
  buildAgtSigningPlaintext,
  calculateSha1Hex,
  buildCertificationFooter,
  signPlaintextRSA_SHA1,
  verifyAgtSignature,
  formatMoneyDecimal,
  formatSystemEntryDate,
} from "./crypto/agtCrypto";

// QR Code Estruturado Oficial AGT
export {
  buildAgtQrPayload,
  buildAgtQrUrl,
  parseAgtQrPayload,
  generateAgtQrDataUrl,
} from "./qr/agtQrCode";
export type { AgtQrParams } from "./qr/agtQrCode";
export { buildInvoicePublicViewUrl, getPublicAppOrigin } from "./qr/invoicePublicUrl";
export {
  invokeIssueFiscalDocument,
  invokeIssueFiscalDocumentForPayment,
} from "./invokeIssueFiscalDocument";
export type {
  IssueFiscalDocumentInput,
  IssueFiscalDocumentResult,
  IssueFiscalDocType,
} from "./invokeIssueFiscalDocument";
export { invokeEstornoRE, requiresNcOrReInsteadOfCancel } from "./invokeEstornoRE";
export { suggestDocTypeForPayment, hasOpenFtForPayment, assertCanIssueFr } from "./fiscalGuards";
export { submitInvoiceToAgtFe } from "./feSubmitGate";
export { downloadThermalReceiptPdf, buildThermalReceiptPdf } from "./thermalPdf";
export { computeEarlyPaymentDiscount, applyScholarshipDiscount } from "./earlyPaymentDiscount";
export {
  checkoutBillingItems,
  payBillingItemNow,
  invoiceBillingItemsLater,
  settleFtWithReceipt,
  creditAndReopenBilling,
  listPendingBillingItems,
} from "./billingLedgerService";
export type { BillingLedgerTender, CheckoutBillingResult } from "./billingLedgerService";
export {
  processStudentPayment,
  issueAdvanceInvoice,
} from "./processStudentPayment";
export type {
  ProcessStudentPaymentInput,
  ProcessStudentPaymentResult,
  ExcessMode,
} from "./processStudentPayment";
export {
  postStudentCredit,
  getStudentCreditBalance,
  findLatestAdvanceInvoiceForStudent,
} from "./studentCreditService";

// Regras Fiscais para Educação (Propinas, Matrículas, Transporte, etc.)
export {
  EDUCATIONAL_TAX_RULES,
  detectEducationalCategory,
  getTaxRuleForLine,
} from "./educationalTaxRules";
export type {
  EducationalServiceCategory,
  EducationalTaxRule,
} from "./educationalTaxRules";

// Gerador de PDF Certificado (jsPDF A4)
export {
  buildInvoicePdf,
  resolveFiscalInvoicePdfInput,
  fetchLogoAsDataUrl,
} from "./invoicePdf";
export type {
  FiscalInvoiceLine,
  FiscalInvoicePdfInput,
} from "./invoicePdf";

// Serviços e Tipos Gerais
export { BillingEngineService } from "./services/billingEngineService";
export { FiscalEmailService } from "./services/fiscalEmailService";
export { FiscalEmissionService } from "./services/fiscalEmissionService";
export { FiscalSeriesService } from "./services/fiscalSeriesService";
export { CreditNoteService, issueCreditNote } from "./services/creditNoteService";
export { calculateFiscalDocument } from "./services/fiscalCalculations";
export { AgtFiscalEngine } from "./AgtFiscalEngine";
export { SaftGenerator } from "./saft/saftGenerator";
export type * from "./types";


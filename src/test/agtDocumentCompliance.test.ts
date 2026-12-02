import { describe, it, expect } from "vitest";
import {
  buildAgtSigningPlaintext,
  buildCertificationFooter,
  extractHashControl,
  signPlaintextRSA_SHA1,
  verifyAgtSignature,
  DEFAULT_AGT_PRIVATE_KEY_PEM,
} from "../lib/fiscal/crypto/agtCrypto";
import { buildAgtQrPayload } from "../lib/fiscal/qr/agtQrCode";
import { FiscalSeriesService } from "../lib/fiscal/services/fiscalSeriesService";
import { FiscalEmissionService } from "../lib/fiscal/services/fiscalEmissionService";
import { SaftGenerator } from "../lib/fiscal/saft/saftGenerator";
import type { FiscalDocumentInput, FiscalSeriesRecord, EmittedFiscalDocument } from "../lib/fiscal/types";

/**
 * Par de chaves de teste (PKCS#8 + SPKI) alinhado com DEFAULT_AGT_PRIVATE_KEY_PEM.
 */
const TEST_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDSOk0k3r86LHOiwLIAO+UyThlU
wjRlVDcHLd4Mj+BUOxxefi7/spEDtKEGACPVawLyPiIynyG+mNKeFCiW2hqTPykH
MlUj/ogZ+ElG5lQhwkbPfXyx9K5aF7DwqGTdu6uh8eFQX8Myuz6Bq6geFBzLBMnR
MLVu05UTGrb9+eUlJwIDAQAB
-----END PUBLIC KEY-----`;

const SCHOOL_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const SCHOOL_NIF = "5000123456";

function baseSeries(docType: FiscalSeriesRecord["documentType"]): FiscalSeriesRecord {
  return FiscalSeriesService.createInitialSeries({
    schoolId: SCHOOL_ID,
    seriesCode: "EDK",
    documentType: docType,
    fiscalYear: 2026,
  });
}

function assertAgtSignedDocument(doc: EmittedFiscalDocument, expectedType: string) {
  expect(doc.docType).toBe(expectedType);
  expect(doc.documentNumber.startsWith(`${expectedType} `)).toBe(true);
  expect(doc.hashControl).toHaveLength(4);
  // FE v2.0: QR = URL Quiosque; legado structured A:*D:{tipo}*H:{hash}
  const qr = doc.qrCodePayload || "";
  if (qr.includes("quiosqueagt.minfin.gov.ao")) {
    expect(qr).toContain("consultar-fe");
    expect(qr).toContain(encodeURIComponent(doc.documentNumber).replace(/%20/g, "%20"));
  } else {
    expect(qr).toContain(`D:${expectedType}`);
    expect(qr).toContain(`H:${doc.hashControl}`);
    expect(qr).toMatch(/^A:/);
  }
  expect(doc.certificationFooter).toContain(doc.hashControl);
  expect(doc.certificationFooter).toMatch(/Processado por programa validado/);
  expect(doc.certificationFooter).toContain("Edukamba");
  expect(doc.plaintext).toBeTruthy();
}

describe("Conformidade AGT — documentos fiscais Edukamba (sem Vendus)", () => {
  it("FT: assinatura RSA-SHA1, hash_control, QR estruturado e verificação com chave pública", async () => {
    const { document } = await FiscalEmissionService.emitDocument(
      {
        schoolId: SCHOOL_ID,
        docType: "FT",
        seriesCode: "EDK",
        fiscalYear: 2026,
        invoiceDate: "2026-12-01",
        customerNif: "5417892345",
        customerName: "Encarregado Teste",
        lines: [
          {
            productCode: "PROP-01",
            productDescription: "Propina Dezembro 2026",
            quantity: 1,
            unitPrice: 45000,
            taxPercentage: 0,
            taxExemptionCode: "M11",
            taxExemptionReason: "Isenção no domínio da educação",
          },
        ],
      } as FiscalDocumentInput,
      {
        series: baseSeries("FT"),
        schoolNif: SCHOOL_NIF,
        privateKeyPem: DEFAULT_AGT_PRIVATE_KEY_PEM,
        certificationNumber: "0/AGT/2026",
        softwareVersion: "1.0.0",
      },
    );

    assertAgtSignedDocument(document, "FT");
    expect(document.plaintext.split(";")).toHaveLength(5);
    expect(document.plaintext).toContain("FT EDK/1");
    expect(document.plaintext).toContain("45000.00");
    expect(verifyAgtSignature(document.plaintext, document.hash, TEST_PUBLIC_KEY_PEM)).toBe(true);
    expect(extractHashControl(document.hash)).toBe(document.hashControl);
  });

  it("FR: fatura-recibo com settlement e QR AGT válido", async () => {
    const { document } = await FiscalEmissionService.emitDocument(
      {
        schoolId: SCHOOL_ID,
        docType: "FR",
        seriesCode: "EDK",
        fiscalYear: 2026,
        invoiceDate: "2026-12-01",
        customerNif: null,
        customerName: null,
        lines: [
          {
            productCode: "MAT-01",
            productDescription: "Taxa de Matrícula 2026/2027",
            quantity: 1,
            unitPrice: 25000,
            taxPercentage: 0,
            taxExemptionCode: "M11",
            taxExemptionReason: "Isenção no domínio da educação",
          },
        ],
      } as FiscalDocumentInput,
      {
        series: baseSeries("FR"),
        schoolNif: SCHOOL_NIF,
        privateKeyPem: DEFAULT_AGT_PRIVATE_KEY_PEM,
      },
    );

    assertAgtSignedDocument(document, "FR");
    expect(document.customerNif).toBe("999999999");
    expect(document.customerName).toBe("Consumidor Final");
    expect(document.qrCodePayload.startsWith("A:")).toBe(true);
    expect(document.qrCodePayload).toContain("G:FR EDK/1");
  });

  it("NC: referencia documento de origem, assinatura própria e QR D:NC", async () => {
    const originalInvoice: EmittedFiscalDocument = {
      id: "ft-1",
      schoolId: SCHOOL_ID,
      docType: "FT",
      seriesCode: "EDK",
      docNumber: 1,
      documentNumber: "FT EDK/1",
      fiscalYear: 2026,
      invoiceDate: "2026-11-01",
      systemEntryDate: "2026-11-01T10:00:00",
      customerNif: "5417892345",
      customerName: "Encarregado Teste",
      customerCountry: "AO",
      lines: [
        {
          lineNumber: 1,
          productCode: "PROP-01",
          productDescription: "Propina Dezembro 2026",
          quantity: 1,
          unitOfMeasure: "UN",
          unitPrice: 45000,
          grossAmountBeforeDiscount: 45000,
          effectiveDiscountAmount: 0,
          netAmount: 45000,
          taxAmount: 0,
          totalGrossAmount: 45000,
          taxPercentage: 0,
          taxCode: "ISE",
          taxExemptionCode: "M11",
          taxExemptionReason: "Isenção no domínio da educação",
        },
      ],
      subtotalNet: 45000,
      discountGlobalAmount: 0,
      taxPayable: 0,
      grossTotal: 45000,
      taxSummary: [],
      plaintext: "",
      hash: "",
      hashControl: "0000",
      documentHashSha1Hex: "",
      previousDocumentHash: "",
      certificationFooter: "",
      qrCodePayload: "",
      status: "N",
    };

    const { document } = await FiscalEmissionService.emitCreditNote({
      originalInvoice,
      reason: "Anulação por erro de faturação",
      seriesNC: baseSeries("NC"),
      schoolNif: SCHOOL_NIF,
      privateKeyPem: DEFAULT_AGT_PRIVATE_KEY_PEM,
    });

    assertAgtSignedDocument(document, "NC");
    expect(document.referencedDocumentNumber).toBe("FT EDK/1");
    expect(document.rectificationReason).toContain("Anulação");
    expect(document.qrCodePayload.startsWith("A:")).toBe(true);
    expect(document.qrCodePayload).toContain("D:NC");
  });

  it("PF: pró-forma não encadeia hash comercial e declara que não serve de fatura", async () => {
    const { document } = await FiscalEmissionService.emitDocument(
      {
        schoolId: SCHOOL_ID,
        docType: "PF",
        seriesCode: "EDK",
        fiscalYear: 2026,
        invoiceDate: "2026-12-01",
        customerNif: "5417892345",
        customerName: "Empresa Exemplo",
        lines: [
          {
            productCode: "PROP-01",
            productDescription: "Proposta de propinas anuais",
            quantity: 12,
            unitPrice: 40000,
            taxPercentage: 0,
            taxExemptionCode: "M11",
            taxExemptionReason: "Isenção no domínio da educação",
          },
        ],
      } as FiscalDocumentInput,
      {
        series: baseSeries("PF"),
        schoolNif: SCHOOL_NIF,
        privateKeyPem: DEFAULT_AGT_PRIVATE_KEY_PEM,
      },
    );

    expect(document.docType).toBe("PF");
    expect(document.documentNumber.startsWith("PF ")).toBe(true);
    expect(document.hashControl).toBe("PF00");
    expect(document.certificationFooter.toLowerCase()).toContain("não serve de fatura");
    expect(document.hash).toContain("PRELIMINAR");
    const qr = document.qrCodePayload || "";
    if (qr.includes("quiosqueagt.minfin.gov.ao")) {
      expect(qr).toContain("PF");
    } else {
      expect(qr).toContain("D:PF");
      expect(qr).toContain("H:PF00");
    }
  });

  it("SAF-T (AO): FT/FR/NC em SalesInvoices e RC em Payments, sem Vendus", () => {
    const makeDoc = (
      docType: EmittedFiscalDocument["docType"],
      documentNumber: string,
      extras: Partial<EmittedFiscalDocument> = {},
    ): EmittedFiscalDocument => {
      const plaintext = buildAgtSigningPlaintext({
        invoiceDateYYYYMMDD: "2026-12-01",
        systemEntryDateISO: "2026-12-01T10:00:00",
        documentNumberFull: documentNumber,
        grossTotal: 10000,
        previousDocumentHash: "",
      });
      const hash = docType === "PF" ? "N/A" : signPlaintextRSA_SHA1(plaintext, DEFAULT_AGT_PRIVATE_KEY_PEM);
      const hashControl = docType === "PF" ? "PF00" : extractHashControl(hash);
      return {
        schoolId: SCHOOL_ID,
        docType,
        seriesCode: "EDK",
        docNumber: 1,
        documentNumber,
        fiscalYear: 2026,
        invoiceDate: "2026-12-01",
        systemEntryDate: "2026-12-01T10:00:00",
        customerNif: "999999999",
        customerName: "Consumidor Final",
        customerCountry: "AO",
        lines: [
          {
            lineNumber: 1,
            productCode: "EDU-01",
            productDescription: "Serviço escolar",
            quantity: 1,
            unitOfMeasure: "UN",
            unitPrice: 10000,
            grossAmountBeforeDiscount: 10000,
            effectiveDiscountAmount: 0,
            netAmount: 10000,
            taxAmount: 0,
            totalGrossAmount: 10000,
            taxPercentage: 0,
            taxCode: "ISE",
            taxExemptionCode: "M11",
            taxExemptionReason: "Isenção no domínio da educação",
          },
        ],
        subtotalNet: 10000,
        discountGlobalAmount: 0,
        taxPayable: 0,
        grossTotal: 10000,
        taxSummary: [{ taxCode: "ISE", taxPercentage: 0, taxBase: 10000, taxAmount: 0, taxExemptionCode: "M11" }],
        plaintext,
        hash,
        hashControl,
        documentHashSha1Hex: "abc",
        previousDocumentHash: "",
        certificationFooter: buildCertificationFooter(hashControl, "0/AGT/2026", "1.0.0"),
        qrCodePayload: buildAgtQrPayload({
          nifEmissor: SCHOOL_NIF,
          nifCliente: "999999999",
          pais: "AO",
          tipoDoc: docType,
          estado: "N",
          data: "2026-12-01",
          numDoc: documentNumber,
          hash4Chars: hashControl,
          totalLiquido: 10000,
          totalIva: 0,
          totalDocumento: 10000,
          format: "structured",
        }),
        status: "N",
        ...extras,
      };
    };

    const ft = makeDoc("FT", "FT EDK/1");
    const fr = makeDoc("FR", "FR EDK/1");
    const nc = makeDoc("NC", "NC EDK/1", {
      referencedDocumentNumber: "FT EDK/1",
      referencedDocumentDate: "2026-12-01",
      rectificationReason: "Erro de faturação",
    });
    const rc = makeDoc("RC", "RC EDK/1", {
      referencedDocumentNumber: "FT EDK/1",
      referencedDocumentDate: "2026-12-01",
    });

    const xml = SaftGenerator.generateXml({
      company: { name: "Colégio Teste", nif: SCHOOL_NIF, address: "Luanda", city: "Luanda" },
      fiscalYear: 2026,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      documents: [ft, fr, nc, rc],
    });

    expect(xml).not.toMatch(/vendus/i);
    expect(xml).toContain("<AuditFile");
    expect(xml).toContain("<SalesInvoices>");
    expect(xml).toContain("<InvoiceNo>FT EDK/1</InvoiceNo>");
    expect(xml).toContain("<InvoiceNo>FR EDK/1</InvoiceNo>");
    expect(xml).toContain("<InvoiceNo>NC EDK/1</InvoiceNo>");
    expect(xml).toContain("<InvoiceType>FT</InvoiceType>");
    expect(xml).toContain("<InvoiceType>FR</InvoiceType>");
    expect(xml).toContain("<InvoiceType>NC</InvoiceType>");

    const sales = xml.substring(xml.indexOf("<SalesInvoices>"), xml.indexOf("</SalesInvoices>"));
    expect(sales).not.toContain("RC EDK/1");

    expect(xml).toContain("<Payments>");
    expect(xml).toContain("<PaymentRefNo>RC EDK/1</PaymentRefNo>");
    expect(xml).toContain("<OriginatingON>FT EDK/1</OriginatingON>");

    const validation = SaftGenerator.validateSaftIntegrity(xml);
    expect(validation.isValid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(validation.summary.numberOfEntries).toBe(3);
    expect(validation.summary.paymentsEntries).toBe(1);
  });
});

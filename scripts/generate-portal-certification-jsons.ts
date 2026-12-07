/**
 * Gera payloads JSON `registarFactura` (Schema v2.0, JWS RS256) para colar no
 * Portal do Parceiro AGT — Certificação de Software · Cenário C1.
 *
 * Tipos: FR, FT, NC, ND, RC, RE
 * Saída: tmp/agt-certificacao/c1-*.json
 *
 * Uso (offline — Portal do Parceiro valida estrutura + JWS sem HTTP):
 *   npm run generate:agt-c1-jsons
 *
 * Env obrigatórias:
 *   AGT_TAX_REGISTRATION_NUMBER          (default 5480041924)
 *   AGT_SOFTWARE_PRIVATE_KEY[_PATH]      (produtor Edukamba → jwsSoftwareSignature)
 *   AGT_SCHOOL_PRIVATE_KEY[_PATH]        (contribuinte/emissor → jwsDocumentSignature)
 *
 * Env opcionais:
 *   AGT_SOFTWARE_VALIDATION_NUMBER, AGT_ESTABLISHMENT_NUMBER, AGT_EAC_CODE
 *   AGT_CUSTOMER_NIF_NATIONAL (default = NIF emissor; tem de existir na AGT)
 *   AGT_FETCH_SERIES=1  → opcional: pedir séries reais via sifphml (precisa AGT_API_USER/PASS)
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  AgtElectronicBillingService,
  formatDocumentNo,
  printErrorList,
  round2,
  type AgtDocumentLine,
  type AgtFeDocument,
  type AgtPaymentReceipt,
  type AgtWithholdingTax,
  type DocumentTotals,
} from "../src/lib/fiscal/agtFeV2/AgtElectronicBillingService";

const OUT_DIR = path.resolve(process.cwd(), "tmp/agt-certificacao");

/** FT primeiro — os seus documentNo servem de referência a NC/ND/RC */
const DOC_TYPES = ["FT", "FR", "NC", "ND", "RC", "RE"] as const;
type DocType = (typeof DOC_TYPES)[number];

const FILE_NAMES: Record<DocType, string> = {
  FR: "c1-factura-recibo.json",
  FT: "c1-factura.json",
  NC: "c1-nota-credito.json",
  ND: "c1-nota-debito.json",
  RC: "c1-recibo.json",
  RE: "c1-estorno.json",
};

/** Tipos que usam paymentReceipt em vez de lines[] */
const RECEIPT_TYPES = new Set<DocType>(["RC"]);

function loadDotEnvFiles(): void {
  // .env por último vence (inclui AGT_TAX_REGISTRATION_NUMBER), mesmo se a shell
  // tiver um NIF antigo de testes anteriores.
  for (const name of [".env.agt", ".env.local", ".env"]) {
    const p = path.resolve(process.cwd(), name);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!val) continue;
      process.env[key] = val;
    }
  }
}

function readPem(envValue: string | undefined, pathEnv: string | undefined, fallbacks: string[]): string {
  if (envValue?.trim()) return envValue;
  for (const rel of [pathEnv?.trim(), ...fallbacks].filter(Boolean) as string[]) {
    const abs = path.isAbsolute(rel) ? rel : path.resolve(process.cwd(), rel);
    if (fs.existsSync(abs)) return fs.readFileSync(abs, "utf8");
  }
  return "";
}

function todayYYYYMMDD(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowIsoZ(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

type ScenarioKind = "educacao_ise" | "cf_iva14" | "empresa_retencao" | "estrangeiro_ise";

type ScenarioDef = {
  kind: ScenarioKind;
  label: string;
  customerCountry: string;
  customerTaxID: string;
  companyName: string;
  net: number;
  operationType: string;
  taxCode: string;
  taxPercentage: number;
  taxExemptionCode?: string;
  taxExemptionReason?: string;
  withholding?: AgtWithholdingTax;
};

function buildScenarios(nationalNif: string): ScenarioDef[] {
  return [
    {
      kind: "educacao_ise",
      label: "Cliente nacional + educação SE + ISE M11",
      customerCountry: "AO",
      customerTaxID: nationalNif,
      companyName: "Consumidor Final",
      net: 25000,
      operationType: "SE",
      taxCode: "ISE",
      taxPercentage: 0,
      taxExemptionCode: "M11",
      taxExemptionReason: "Isenção no domínio da educação (Artigo 12.º do CIVA)",
    },
    {
      kind: "cf_iva14",
      label: "Consumidor Final 999999999 + IVA NOR 14%",
      customerCountry: "AO",
      customerTaxID: "999999999",
      companyName: "Consumidor Final",
      net: 10000,
      operationType: "SS",
      taxCode: "NOR",
      taxPercentage: 14,
    },
    {
      kind: "empresa_retencao",
      label: "Empresa AO + IVA 14% + retenção II 6.5%",
      customerCountry: "AO",
      customerTaxID: nationalNif,
      companyName: "Consumidor Final",
      net: 20000,
      operationType: "SS",
      taxCode: "NOR",
      taxPercentage: 14,
      withholding: {
        withholdingTaxType: "II",
        withholdingTaxDescription: "Retenção na fonte de 6.5% — Imposto Industrial",
        withholdingTaxAmount: round2(20000 * 0.065),
      },
    },
    {
      kind: "estrangeiro_ise",
      label: "Cliente PT + ISE M05 exportação serviços",
      customerCountry: "PT",
      customerTaxID: "PT987654321",
      companyName: "Cliente Exemplo Lda",
      net: 30000,
      operationType: "SE",
      taxCode: "ISE",
      taxPercentage: 0,
      taxExemptionCode: "M05",
      taxExemptionReason: "Isenção — exportação de serviços",
    },
  ];
}

function totalsFromNet(net: number, taxPercentage: number): DocumentTotals {
  const netTotal = round2(net);
  const taxPayable = round2(netTotal * (taxPercentage / 100));
  return { taxPayable, netTotal, grossTotal: round2(netTotal + taxPayable) };
}

function buildLine(args: {
  scenario: ScenarioDef;
  lineNumber?: number;
  productCode: string;
  productDescription: string;
  /** NC: debit; resto: credit */
  asDebit?: boolean;
  reference?: { reference: string; reason: string };
}): AgtDocumentLine {
  const s = args.scenario;
  const totals = totalsFromNet(s.net, s.taxPercentage);
  const amount = totals.netTotal;
  const line: AgtDocumentLine = {
    lineNumber: args.lineNumber ?? 1,
    productCode: args.productCode,
    productDescription: args.productDescription,
    quantity: 1,
    unitOfMeasure: "UN",
    unitPrice: amount,
    unitPriceBase: amount,
    operationType: s.operationType,
    settlementAmount: 0,
    taxes: [
      {
        taxType: "IVA",
        taxCountryRegion: "AO",
        taxCode: s.taxCode,
        taxPercentage: s.taxPercentage,
        taxContribution: totals.taxPayable,
        ...(s.taxExemptionCode
          ? {
              taxExemptionCode: s.taxExemptionCode,
              taxExemptionReason: s.taxExemptionReason || "",
            }
          : {}),
      },
    ],
  };
  if (args.asDebit) {
    line.debitAmount = amount;
  } else {
    line.creditAmount = amount;
  }
  if (args.reference) {
    line.referenceInfo = {
      reference: args.reference.reference,
      reason: args.reference.reason,
      referenceItemLineNo: 1,
    };
  }
  return line;
}

function buildPaymentReceipt(args: {
  originatingON: string;
  documentDate: string;
  amount: number;
}): AgtPaymentReceipt {
  return {
    paymentDate: args.documentDate,
    paymentMechanism: "NU",
    sourceDocuments: [
      {
        lineNo: 1,
        sourceDocumentID: {
          originatingON: args.originatingON,
          documentDate: args.documentDate,
        },
        creditAmount: round2(args.amount),
      },
    ],
  };
}

type SeriesCursor = { seriesCode: string; next: number };

function allocNo(docType: string, cursor: SeriesCursor): string {
  const documentNo = formatDocumentNo(docType, cursor.seriesCode, cursor.next);
  cursor.next += 1;
  return documentNo;
}

async function main(): Promise<void> {
  loadDotEnvFiles();

  console.log("=".repeat(78));
  console.log(" AGT Portal · Geração JSON Certificação C1 (registarFactura v2.0)");
  console.log("=".repeat(78));

  const softwarePrivateKeyPem = readPem(
    process.env.AGT_SOFTWARE_PRIVATE_KEY,
    process.env.AGT_SOFTWARE_PRIVATE_KEY_PATH,
    [
      ".tmp-agt-keys/agt_software_private_4096.pem",
      ".tmp-agt-keys/agt_private_key.pem",
      "agt_software_private.pem",
    ],
  );
  const schoolPrivateKeyPem = readPem(
    process.env.AGT_SCHOOL_PRIVATE_KEY || process.env.AGT_PRIVATE_KEY,
    process.env.AGT_SCHOOL_PRIVATE_KEY_PATH || process.env.AGT_PRIVATE_KEY_PATH,
    ["chave_agt.pem", "private_key.pem", ".tmp-agt-keys/agt_school_private.pem"],
  );

  // NIF emissor (PJ no Portal do Parceiro) — default: empresa Edukamba/teste
  const taxRegistrationNumber = (
    process.env.AGT_TAX_REGISTRATION_NUMBER || "5480041924"
  ).trim();
  const fetchSeries = process.env.AGT_FETCH_SERIES === "1";
  const apiUser = (process.env.AGT_API_USER || "").trim();
  const apiPass = (process.env.AGT_API_PASS || "").trim();

  const missing: string[] = [];
  if (!taxRegistrationNumber) missing.push("AGT_TAX_REGISTRATION_NUMBER");
  if (!softwarePrivateKeyPem) missing.push("AGT_SOFTWARE_PRIVATE_KEY[_PATH]");
  if (!schoolPrivateKeyPem) missing.push("AGT_SCHOOL_PRIVATE_KEY[_PATH]");
  if (fetchSeries) {
    if (!apiUser) missing.push("AGT_API_USER (só com AGT_FETCH_SERIES=1)");
    if (!apiPass) missing.push("AGT_API_PASS (só com AGT_FETCH_SERIES=1)");
  }
  if (missing.length) {
    throw new Error(`Variáveis em falta:\n  - ${missing.join("\n  - ")}`);
  }

  const svc = new AgtElectronicBillingService({
    environment: "homologation",
    // Credenciais HTTP só usadas se AGT_FETCH_SERIES=1
    apiUser: apiUser || "offline",
    apiPass: apiPass || "offline",
    taxRegistrationNumber,
    softwarePrivateKeyPem,
    schoolPrivateKeyPem,
    softwareValidationNumber:
      process.env.AGT_SOFTWARE_VALIDATION_NUMBER ||
      process.env.VITE_SAFT_SOFTWARE_VALIDATION_NUMBER ||
      "FE/496/AGT/2026",
    establishmentNumber: process.env.AGT_ESTABLISHMENT_NUMBER || "SEDE",
    eacCode: process.env.AGT_EAC_CODE,
  });

  const year = new Date().getFullYear();
  const yy = String(year).slice(-2);
  const documentDate = todayYYYYMMDD();
  const systemEntryDate = nowIsoZ();
  // Cliente nacional: genérico AGT 999999999 (Consumidor Final) — aceite no Portal.
  const nationalNif = (process.env.AGT_CUSTOMER_NIF_NATIONAL || "999999999").trim();
  const scenarios = buildScenarios(nationalNif);

  const seriesNeeded = Array.from(new Set<string>([...DOC_TYPES]));
  const cursors = new Map<string, SeriesCursor>();

  console.log(`\n[1] NIF emissor: ${taxRegistrationNumber}`);
  console.log(
    fetchSeries
      ? "[1b] A pedir séries reais via sifphml (AGT_FETCH_SERIES=1)…"
      : "[1b] Modo offline — séries de teste locais (sem AGT_API_USER/PASS)…",
  );

  for (const docType of seriesNeeded) {
    if (!fetchSeries) {
      // Ex.: FT FT26S1N/1  ·  FR FR26S1N/1
      const seriesCode = `${docType}${yy}S1N`;
      cursors.set(docType, { seriesCode, next: 1 });
      console.log(`  ${docType}: ${formatDocumentNo(docType, seriesCode, 1)} …`);
      continue;
    }
    try {
      const series = await svc.ensureSerie({
        documentType: docType,
        seriesYear: year,
        establishmentNumber: "SEDE",
      });
      cursors.set(docType, { seriesCode: series.seriesCode, next: series.nextSequence });
      console.log(`  ${docType}: ${series.seriesCode} (seq ${series.nextSequence}, via ${series.source})`);
      if (series.requestHttp && !series.requestHttp.ok) {
        printErrorList(`solicitarSerie ${docType}`, series.requestHttp.body);
      }
    } catch (err) {
      console.error(`  ✗ ${docType}:`, err instanceof Error ? err.message : err);
      throw err;
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  /** documentNo das 4 FT C1 — usados como referência em NC/ND/RC */
  const originFtNos: string[] = [];

  const manifest: Record<string, unknown> = {
    generatedAt: nowIsoZ(),
    schemaVersion: "2.0",
    taxRegistrationNumber,
    productId: "Edukamba",
    productVersion: "1.0.0",
    softwareValidationNumber: svc.getSoftwareInfo().softwareInfoDetail.softwareValidationNumber,
    establishmentNumber: svc.establishmentNumber,
    originReferences: {
      FT: originFtNos,
      note:
        "NC/ND/RC referenciam as FT de c1-factura.json (FT26S1N/1..4).",
    },
    files: [] as string[],
  };

  console.log("\n[2] Gerar JSONs assinados (4 documentos C1 por tipo)…");

  for (const docType of DOC_TYPES) {
    const cursor = cursors.get(docType)!;
    const documents: AgtFeDocument[] = [];

    scenarios.forEach((scenario, idx) => {
      const documentNo = allocNo(docType, cursor);
      if (docType === "FT") originFtNos.push(documentNo);

      const totals = totalsFromNet(scenario.net, scenario.taxPercentage);
      const productCode = `C1-${docType}-${idx + 1}`;
      const productDescription = `C1 ${docType} · ${scenario.label}`;

      if (RECEIPT_TYPES.has(docType)) {
        const paymentReceipt = buildPaymentReceipt({
          originatingON: originFtNos[idx]!,
          documentDate,
          amount: totals.netTotal,
        });
        documents.push(
          svc.buildSignedDocument({
            documentNo,
            documentStatus: "N",
            documentDate,
            documentType: docType,
            systemEntryDate,
            customerTaxID: scenario.customerTaxID,
            customerCountry: scenario.customerCountry,
            companyName: scenario.companyName,
            paymentReceipt,
            documentTotals: totals,
            ...(scenario.withholding ? { withholdingTaxList: [scenario.withholding] } : {}),
          }),
        );
        return;
      }

      const isNc = docType === "NC";
      const isNd = docType === "ND";
      const needsRef = isNc || isNd;
      const line = buildLine({
        scenario,
        productCode,
        productDescription,
        asDebit: isNc,
        reference: needsRef
          ? {
              reference: originFtNos[idx]!,
              reason: isNc
                ? "Anulação / devolução parcial — homologação C1"
                : "Encargo complementar — homologação C1",
            }
          : undefined,
      });

      documents.push(
        svc.buildSignedDocument({
          documentNo,
          documentStatus: "N",
          documentDate,
          documentType: docType,
          systemEntryDate,
          customerTaxID: scenario.customerTaxID,
          customerCountry: scenario.customerCountry,
          companyName: scenario.companyName,
          lines: [line],
          documentTotals: totals,
          ...(scenario.withholding ? { withholdingTaxList: [scenario.withholding] } : {}),
        }),
      );
    });

    const payload = svc.buildRegistarFacturaPayload(documents);
    // Garante numberOfEntries exacto
    payload.numberOfEntries = documents.length;
    // submissionUUID estável por ficheiro (útil para auditoria local)
    payload.submissionUUID = randomUUID();

    const fileName = FILE_NAMES[docType];
    const outPath = path.join(OUT_DIR, fileName);
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
    (manifest.files as string[]).push(fileName);
    console.log(`  ✓ ${fileName}  (${documents.length} docs · série ${cursor.seriesCode})`);
  }

  // Ficheiro auxiliar com as origens referenciadas (para o utilizador submeter antes, se necessário)
  const originsPayload = {
    note: "Documentos de origem usados em referenceInfo / paymentReceipt (NC, ND, RC).",
    documentDate,
    FT: originFtNos,
  };
  fs.writeFileSync(
    path.join(OUT_DIR, "c1-origens-referencia.json"),
    JSON.stringify(originsPayload, null, 2),
    "utf8",
  );
  fs.writeFileSync(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

  console.log("\n[3] Saída:");
  console.log(`  ${OUT_DIR}`);
  console.log("  Copiar cada c1-*.json para a caixa «Insere o JSON» do Portal do Parceiro.");
  console.log("=".repeat(78));
}

main().catch((err) => {
  console.error("\nFalha ao gerar JSONs C1:", err instanceof Error ? err.message : err);
  process.exit(1);
});

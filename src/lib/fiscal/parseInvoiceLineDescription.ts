export type ParsedInvoiceLine = {
  description: string;
  amount: number;
  taxPercentage: number;
  exemptionCode?: string;
  exemptionReason?: string;
};

function parseAmount(raw: string): number {
  return parseFloat(raw.replace(/\s/g, "").replace(",", ".")) || 0;
}

function taxFromToken(token: string): Pick<ParsedInvoiceLine, "taxPercentage" | "exemptionCode" | "exemptionReason"> {
  const value = token.trim();
  if (value === "0_M04") {
    return {
      taxPercentage: 0,
      exemptionCode: "M04",
      exemptionReason: "Não sujeito a IVA nos termos do CIVA",
    };
  }
  if (value === "0_M11" || value === "0") {
    return {
      taxPercentage: 0,
      exemptionCode: "M11",
      exemptionReason: "Isenção no domínio da educação",
    };
  }
  return { taxPercentage: parseFloat(value) || 0 };
}

/** Lê linhas no formato `Desc:Valor:0_M11`, separadas por `;` ou `|`. */
export function parseInvoiceLineDescription(raw: string | null | undefined): ParsedInvoiceLine[] {
  const text = (raw ?? "").trim();
  if (!text) return [];

  const parts = text.split(/[;|]/).map((part) => part.trim()).filter(Boolean);
  const lines: ParsedInvoiceLine[] = [];

  for (const part of parts) {
    const withTax = /^(.+):(\d[\d\s.,]*):(\d+(?:_M\d+)?)$/.exec(part);
    if (withTax) {
      lines.push({
        description: withTax[1].trim(),
        amount: parseAmount(withTax[2]),
        ...taxFromToken(withTax[3]),
      });
      continue;
    }

    const amountOnly = /^(.+):(\d[\d\s.,]*)$/.exec(part);
    if (amountOnly) {
      lines.push({
        description: amountOnly[1].trim(),
        amount: parseAmount(amountOnly[2]),
        taxPercentage: 0,
        exemptionCode: "M11",
        exemptionReason: "Isenção no domínio da educação",
      });
    }
  }

  return lines;
}

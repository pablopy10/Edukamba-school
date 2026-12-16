import { supabase } from "@/integrations/supabase/client";

export type AgtFeAction =
  | "uploadSchoolKey"
  | "solicitarSerie"
  | "ensureYearSeries"
  | "listarSeries"
  | "registarFactura"
  | "obterEstado"
  | "consultarFactura"
  | "listarFacturas";

export async function invokeAgtElectronicBilling<T = Record<string, unknown>>(
  action: AgtFeAction,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke("agt-electronic-billing", {
    body: { action, ...body },
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export async function submitInvoicesToAgt(schoolId: string, invoiceIds: string[]) {
  return invokeAgtElectronicBilling("registarFactura", {
    school_id: schoolId,
    invoice_ids: invoiceIds,
  });
}

export async function requestAgtSeriesForYear(
  schoolId: string,
  fiscalYear: number,
  documentTypes: string[] = ["FT", "FR", "RC", "NC", "ND", "RE", "FA"],
) {
  return invokeAgtElectronicBilling("ensureYearSeries", {
    school_id: schoolId,
    series_year: fiscalYear,
    document_types: documentTypes,
  });
}

export async function uploadSchoolAgtKey(input: {
  schoolId: string;
  privateKeyPem: string;
  publicKeyPem?: string;
  establishmentNumber?: string;
  eacCode?: string;
  environment?: "homologation" | "production";
}) {
  return invokeAgtElectronicBilling("uploadSchoolKey", {
    school_id: input.schoolId,
    private_key_pem: input.privateKeyPem,
    public_key_pem: input.publicKeyPem,
    establishment_number: input.establishmentNumber,
    eac_code: input.eacCode,
    environment: input.environment,
    enable: true,
  });
}

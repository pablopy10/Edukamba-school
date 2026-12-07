import { supabase } from "@/integrations/supabase/client";

/**
 * Descrição de linha fiscal para taxa de matrícula / renovação, com ano letivo.
 * Ex.: "Taxa de matrícula - 2025/2026" | "Renovação de matrícula - 2025/2026"
 */
export async function resolveEnrollmentLineDescription(
  enrollmentFeeId: string,
): Promise<{ description: string; academicYearLabel: string | null; feeType: string | null }> {
  const { data } = await supabase
    .from("enrollment_fees")
    .select("fee_type, academic_year:academic_years(label)")
    .eq("id", enrollmentFeeId)
    .maybeSingle();

  const feeType = (data?.fee_type as string | null) ?? null;
  const academicYearLabel =
    (data as { academic_year?: { label: string | null } | null } | null)?.academic_year?.label?.trim() ??
    null;

  const base =
    feeType === "RENEWAL" ? "Renovação de matrícula" : "Taxa de matrícula";
  const description = academicYearLabel ? `${base} - ${academicYearLabel}` : base;

  return { description, academicYearLabel, feeType };
}

/** Extrai só o texto legível de um line_description codificado `Desc:Valor:0_M11`. */
export function stripEncodedLineDescription(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  const first = s.split(";")[0]?.trim() ?? s;
  const m = /^(.+):(\d[\d\s.,]*)(?::(\d+(?:_M\d+)?))?$/.exec(first);
  return (m?.[1] ?? first).trim();
}

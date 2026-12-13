/** Client helpers mirroring MED RPC semantics for PDF/UI when RPC unavailable. */

export type MedComponent = "MAC" | "NPP" | "NPT" | "EXAM" | "RECUPERACAO" | "ESPECIAL";

export function inferMedComponent(type: string | null | undefined, explicit?: string | null): MedComponent | null {
  if (explicit && ["MAC", "NPP", "NPT", "EXAM", "RECUPERACAO", "ESPECIAL"].includes(explicit)) {
    return explicit as MedComponent;
  }
  const t = (type ?? "").toLowerCase();
  if (t === "continua" || t === "mac") return "MAC";
  if (t === "teste" || t === "trabalho" || t === "npp") return "NPP";
  if (t === "oral" || t === "npt") return "NPT";
  if (t === "exame" || t === "exam") return "EXAM";
  return null;
}

export function medRound(value: number, mode: string, decimals: number): number {
  if (mode === "none" || Number.isNaN(value)) return value;
  const f = 10 ** decimals;
  if (mode === "floor") return Math.floor(value * f) / f;
  if (mode === "ceil") return Math.ceil(value * f) / f;
  // half_up / half_even
  return Math.round(value * f) / f;
}

export function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** Align classroom.period free-text (mixed locales) with schedule shift buckets. */
export function periodLabelToShift(
  period: string | null | undefined,
): "MORNING" | "AFTERNOON" | "EVENING" | null {
  if (!period) return null;
  const p = period
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  if (/\b(manha|morning|matin)\b/.test(p) || p.includes("manha")) return "MORNING";
  if (
    /\b(tarde|afternoon)\b/.test(p) ||
    (p.includes("apres") && (p.includes("midi") || p.includes("midd")))
  ) {
    return "AFTERNOON";
  }
  if (/\b(noite|evening|night|nuit|soir)\b/.test(p) || p.includes("soire")) return "EVENING";
  return null;
}

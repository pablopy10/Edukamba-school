import { effectiveSchoolIdFromProfile, fetchOwnTenantProfile } from "@/lib/effectiveTenant";
import { resolveDefaultAcademicYearId } from "@/lib/offline/resolveDefaultAcademicYearId";

/** Escola + ano + papel guardados na cache persistente ao login (`teacherPrefetch`). Offline o contexto pode falhar; isto permite as mesmas queryKeys da pré-carga. */
export type TeacherSessionScopeData = {
  schoolId: string;
  academicYearId: string;
  role: string | null;
};

export function teacherSessionScopeQueryKey(userId: string) {
  return ["teacherPrefetch", "sessionScope", userId] as const;
}

export async function fetchTeacherSessionScopeFromProfile(userId: string): Promise<TeacherSessionScopeData | null> {
  const p = await fetchOwnTenantProfile(userId, "role");
  const schoolId = effectiveSchoolIdFromProfile(p);
  if (!schoolId) return null;
  const academicYearId = await resolveDefaultAcademicYearId(schoolId);
  if (!academicYearId) return null;
  return {
    schoolId,
    academicYearId,
    role: typeof p?.role === "string" ? p.role : null,
  };
}

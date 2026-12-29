import { supabase } from "@/integrations/supabase/client";
import { fetchClassroomRosterByEnrollments } from "@/lib/classroomRoster";
import { attendanceMapKey } from "@/lib/attendanceLesson";
import {
  attendanceSelectColumns,
  attendanceSubjectColumnKnownMissing,
  isMissingAttendanceSubjectColumn,
  markAttendanceSubjectColumnMissing,
  markAttendanceSubjectColumnPresent,
} from "@/lib/attendanceSchemaCompat";

export type PresencasStudentRow = {
  id: string;
  full_name: string;
  classroom_id: string | null;
  enrollment_number?: string | null;
};

/** Valores alinhados com `attendance.status` na API. */
export type AttendanceStatus =
  | "PRESENT"
  | "ABSENT"
  | "LATE"
  | "JUSTIFIED"
  | "DISCIPLINARY";

export type PresencasAttendanceRow = {
  id: string;
  student_id: string;
  date: string;
  status: AttendanceStatus;
  notes: string | null;
  schedule_id?: string | null;
  subject_id?: string | null;
};

export type PresencasAttendanceMap = Record<string, PresencasAttendanceRow>;

const fmtISO = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/** Janela larga (~5 meses) para prefetch e trabalho offline fora da vista mensal atual. */
export function defaultAttendancePrefetchRange(reference = new Date()) {
  const pad = 2;
  const start = new Date(reference.getFullYear(), reference.getMonth() - pad, 1);
  const end = new Date(reference.getFullYear(), reference.getMonth() + pad + 1, 0);
  return { startDate: fmtISO(start), endDate: fmtISO(end) };
}

/**
 * Persistida em LS para as chaves de presença do professor coincidirem com o prefetch
 * mesmo dias depois (evita novo intervalo só porque `Date.now` mudou).
 */
export const PRESENCAS_WIDE_RANGE_ANCHOR_LS = "edukamba_presencas_wide_anchor_iso";

export function touchPresencasWideRangeAnchor(d = new Date()) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PRESENCAS_WIDE_RANGE_ANCHOR_LS, d.toISOString());
  } catch {
    /* ignore */
  }
}

export function clearPresencasWideRangeAnchor() {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(PRESENCAS_WIDE_RANGE_ANCHOR_LS);
  } catch {
    /* ignore */
  }
}

/** Leitura síncrona da âncora (para deps de memo / queryKey estável pela sessão). */
export function readPresencasWideRangeAnchorIso(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    return localStorage.getItem(PRESENCAS_WIDE_RANGE_ANCHOR_LS) ?? "";
  } catch {
    return "";
  }
}

function anchoredReferenceDate(): Date {
  if (typeof localStorage === "undefined") return new Date();
  const raw = readPresencasWideRangeAnchorIso();
  if (!raw) return new Date();
  const t = Date.parse(raw);
  return Number.isFinite(t) ? new Date(t) : new Date();
}

/** Mesmo intervalo amplo que o prefetch do professor deve usar sempre online/offline para a mesma âncora. */
export function anchoredWideAttendancePrefetchRange() {
  return defaultAttendancePrefetchRange(anchoredReferenceDate());
}

/** Mês de calendário completo `{startDate,endDate}` em formato ISO (`yyyy-mm-dd`). */
export function attendancePackMonth(reference: Date): { startDate: string; endDate: string } {
  const y = reference.getFullYear();
  const m = reference.getMonth();
  return {
    startDate: fmtISO(new Date(y, m, 1)),
    endDate: fmtISO(new Date(y, m + 1, 0)),
  };
}

/**
 * Une **todos os meses de calendário** que intersectam algum dia da lista — ex.: semana Seg–Dom
 * pode cobrir dois meses; faz um só fetch desse período corrido para cache local.
 */
export function attendancePackRangeFromDates(days: readonly Date[]): { startDate: string; endDate: string } {
  if (!days.length) return attendancePackMonth(new Date());
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const day of days) {
    const t = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    minTs = Math.min(minTs, t);
    maxTs = Math.max(maxTs, t);
  }
  const lo = new Date(minTs);
  const hi = new Date(maxTs);
  const start = new Date(lo.getFullYear(), lo.getMonth(), 1);
  const end = new Date(hi.getFullYear(), hi.getMonth() + 1, 0);
  return { startDate: fmtISO(start), endDate: fmtISO(end) };
}

export type PresencasStudentsKeyInput = {
  schoolId: string;
  academicYearId: string;
  classroomId: string;
  isTeacher: boolean;
  teacherClassroomIds: string[];
  isParent: boolean;
  parentLoading: boolean;
  childIds: string[];
  isStudent: boolean;
  studentLoading: boolean;
  studentId: string | null;
};

export function presencasStudentsQueryKey(input: PresencasStudentsKeyInput) {
  const teacherKey =
    input.isTeacher && input.teacherClassroomIds.length > 0
      ? [...input.teacherClassroomIds].sort().join(",")
      : "_";
  const parentKey = input.isParent ? [...input.childIds].sort().join(",") : "_";
  return [
    "presencas",
    "students",
    input.schoolId,
    input.academicYearId,
    input.classroomId,
    teacherKey,
    parentKey,
    input.isParent,
    input.isTeacher,
    input.isStudent,
    input.studentId,
  ] as const;
}

export async function fetchPresencasStudents(input: PresencasStudentsKeyInput): Promise<PresencasStudentRow[]> {
  if (!input.academicYearId) return [];
  if (input.isParent && input.parentLoading) return [];
  if (input.isStudent && input.studentLoading) return [];
  if (input.isTeacher && input.teacherClassroomIds.length === 0) return [];
  if (input.isParent && input.childIds.length === 0) return [];
  if (input.isStudent && !input.studentId) return [];

  let classroomIds: string[] | undefined;
  if (input.classroomId !== "all") {
    classroomIds = [input.classroomId];
  } else if (input.isTeacher && input.teacherClassroomIds.length > 0) {
    classroomIds = input.teacherClassroomIds;
  }

  const studentIds = input.isParent
    ? input.childIds
    : input.isStudent && input.studentId
      ? [input.studentId]
      : undefined;

  const rows = await fetchClassroomRosterByEnrollments({
    academicYearId: input.academicYearId,
    classroomIds,
    schoolId: input.schoolId,
    studentIds,
  });

  return rows.map((r) => ({
    id: r.id,
    full_name: r.full_name,
    classroom_id: r.classroom_id,
    enrollment_number: r.enrollment_number,
  }));
}

export type PresencasAttendanceKeyInput = {
  schoolId: string;
  classroomId: string;
  isTeacher: boolean;
  teacherClassroomIds: string[];
  startDate: string;
  endDate: string;
};

export function presencasAttendanceQueryKey(input: PresencasAttendanceKeyInput) {
  const teacherKey =
    input.isTeacher && input.teacherClassroomIds.length > 0
      ? [...input.teacherClassroomIds].sort().join(",")
      : "_";
  return [
    "presencas",
    "attendance",
    input.schoolId,
    input.classroomId,
    teacherKey,
    input.startDate,
    input.endDate,
  ] as const;
}

function rowsToAttendanceMap(rows: unknown[] | null): PresencasAttendanceMap {
  const map: PresencasAttendanceMap = {};
  (rows ?? []).forEach((row: any) => {
    map[attendanceMapKey(row.student_id, row.date, row.schedule_id)] = {
      ...row,
      status: row.status as AttendanceStatus,
    };
  });
  return map;
}

async function fetchAttendanceRows(
  input: PresencasAttendanceKeyInput,
  select: string,
) {
  let q = supabase
    .from("attendance")
    .select(select)
    .eq("school_id", input.schoolId)
    .gte("date", input.startDate)
    .lte("date", input.endDate);

  if (input.classroomId !== "all") {
    q = q.eq("classroom_id", input.classroomId);
  } else if (input.isTeacher && input.teacherClassroomIds.length > 0) {
    q = q.in("classroom_id", input.teacherClassroomIds);
  }

  return await q;
}

export async function fetchPresencasAttendance(input: PresencasAttendanceKeyInput): Promise<PresencasAttendanceMap> {
  if (!attendanceSubjectColumnKnownMissing()) {
    const withSubject = await fetchAttendanceRows(input, attendanceSelectColumns(true));
    if (!withSubject.error) {
      markAttendanceSubjectColumnPresent();
      return rowsToAttendanceMap(withSubject.data ?? []);
    }
    if (!isMissingAttendanceSubjectColumn(withSubject.error)) throw withSubject.error;
    markAttendanceSubjectColumnMissing();
  }

  const fallback = await fetchAttendanceRows(input, attendanceSelectColumns(false));
  if (fallback.error) throw fallback.error;
  return rowsToAttendanceMap(fallback.data ?? []);
}

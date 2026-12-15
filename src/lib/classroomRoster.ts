import { supabase } from "@/integrations/supabase/client";

export type ClassroomRosterStudent = {
  id: string;
  full_name: string;
  classroom_id: string | null;
  enrollment_number: string | null;
  avatar_color?: string | null;
  email?: string | null;
  phone?: string | null;
  birth_date?: string | null;
  gender?: string | null;
  school_id?: string | null;
  user_id?: string | null;
};

type RosterOpts = {
  academicYearId: string;
  classroomIds?: string[] | null;
  schoolId?: string | null;
  studentIds?: string[] | null;
  /** Extra student columns beyond id/full_name/enrollment_number/avatar_color */
  studentSelect?: string;
};

/**
 * Alunos de turma(s) via matrículas do ano letivo — preserva histórico após promoção
 * (não usa students.classroom_id, que aponta só para a turma actual).
 * Usado por Presenças, Turmas, Alunos e notas.
 */
export async function fetchClassroomRosterByEnrollments(
  opts: RosterOpts,
): Promise<ClassroomRosterStudent[]> {
  const { academicYearId, classroomIds, schoolId, studentIds } = opts;
  if (!academicYearId) return [];
  if (classroomIds && classroomIds.length === 0) return [];
  if (studentIds && studentIds.length === 0) return [];

  const studentCols =
    opts.studentSelect ?? "id, full_name, enrollment_number, avatar_color, school_id";

  let q = supabase
    .from("enrollments")
    .select(`classroom_id, students!inner(${studentCols})`)
    .eq("academic_year_id", academicYearId)
    .neq("status", "CANCELLED")
    .not("classroom_id", "is", null);

  if (classroomIds && classroomIds.length === 1) {
    q = q.eq("classroom_id", classroomIds[0]!);
  } else if (classroomIds && classroomIds.length > 1) {
    q = q.in("classroom_id", classroomIds);
  }

  if (studentIds && studentIds.length === 1) {
    q = q.eq("student_id", studentIds[0]!);
  } else if (studentIds && studentIds.length > 1) {
    q = q.in("student_id", studentIds);
  }

  const { data, error } = await q;
  if (error) throw error;

  const byId = new Map<string, ClassroomRosterStudent>();
  for (const row of data ?? []) {
    const st = (row as { students: ClassroomRosterStudent | ClassroomRosterStudent[] | null }).students;
    const student = Array.isArray(st) ? st[0] : st;
    if (!student?.id) continue;
    if (schoolId && student.school_id && student.school_id !== schoolId) continue;
    // classroom_id histórico da matrícula (não o ponteiro actual em students)
    byId.set(student.id, {
      ...student,
      classroom_id: (row as { classroom_id: string | null }).classroom_id,
    });
  }

  return [...byId.values()].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt"));
}

/** IDs de turmas em que os alunos tinham matrícula no ano (ex.: encarregado/aluno no ano anterior). */
export async function fetchEnrollmentClassroomIdsForStudents(args: {
  academicYearId: string;
  studentIds: string[];
}): Promise<string[]> {
  const { academicYearId, studentIds } = args;
  if (!academicYearId || studentIds.length === 0) return [];
  const { data, error } = await supabase
    .from("enrollments")
    .select("classroom_id")
    .eq("academic_year_id", academicYearId)
    .in("student_id", studentIds)
    .neq("status", "CANCELLED")
    .not("classroom_id", "is", null);
  if (error) throw error;
  return Array.from(
    new Set((data ?? []).map((r) => r.classroom_id).filter((id): id is string => !!id)),
  );
}

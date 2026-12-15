import { supabase } from "@/integrations/supabase/client";
import type { StudentRow } from "@/components/alunos/StudentFormDialog";
import type { ClassroomRow } from "@/components/turmas/ClassroomFormDialog";
import { fetchClassroomRosterByEnrollments } from "@/lib/classroomRoster";

type ClassroomOpt = { id: string; name: string };

/** Fingerprint estável das turmas do horário (ordenado) — evita cache errado se o horário mudar com o mesmo ano. */
export function teacherScheduleClassroomsFingerprint(classroomIds: readonly string[]): string {
  return [...classroomIds].sort().join("|");
}

/** @deprecated Alias interno; preferir teacherScheduleClassroomsFingerprint. */
function classroomScopeKey(classroomIds: readonly string[]): string {
  return teacherScheduleClassroomsFingerprint(classroomIds);
}

/** Lista de alunos do professor (persistida para offline). */
export function teacherAlunosQueryKey(
  teacherId: string,
  academicYearId: string,
  classroomIds: readonly string[],
): readonly ["alunos", string, string, string] {
  return ["alunos", teacherId, academicYearId, classroomScopeKey(classroomIds)] as const;
}

export type TeacherAlunosQueryData = {
  students: StudentRow[];
  classrooms: ClassroomOpt[];
};

export async function fetchTeacherAlunosQuery(args: {
  academicYearId: string;
  classroomIds: string[];
}): Promise<TeacherAlunosQueryData> {
  const { academicYearId, classroomIds } = args;
  if (classroomIds.length === 0) {
    return { students: [], classrooms: [] };
  }

  const classroomsQuery = supabase
    .from("classrooms")
    .select("id, name")
    .eq("academic_year_id", academicYearId)
    .in("id", classroomIds)
    .order("name");

  const [{ data: cData, error: cErr }, roster] = await Promise.all([
    classroomsQuery,
    fetchClassroomRosterByEnrollments({
      academicYearId,
      classroomIds,
      studentSelect:
        "id, full_name, email, phone, birth_date, gender, enrollment_number, avatar_color, school_id, user_id",
    }),
  ]);

  if (cErr) throw cErr;

  const classroomList = (cData ?? []) as ClassroomOpt[];
  const classroomMeta = new Map(classroomList.map((c) => [c.id, c]));

  const students = roster.map((r) => ({
    ...r,
    classrooms: r.classroom_id
      ? { id: r.classroom_id, name: classroomMeta.get(r.classroom_id)?.name ?? "", homeroom_teacher: null }
      : null,
  })) as unknown as StudentRow[];

  return {
    students,
    classrooms: classroomList,
  };
}

export type TeacherTurmasClassroom = ClassroomRow & {
  courses?: { id: string; name: string } | null;
  academic_years?: { id: string; label: string } | null;
  homeroom_teacher?: { id: string; full_name: string } | null;
  studentCount: number;
};

export type TeacherTurmasQueryData = {
  classrooms: TeacherTurmasClassroom[];
  courses: { id: string; name: string }[];
  years: { id: string; label: string; is_active: boolean | null }[];
};

export function teacherTurmasQueryKey(
  teacherId: string,
  academicYearId: string,
  classroomIds: readonly string[],
): readonly ["turmas", string, string, string] {
  return ["turmas", teacherId, academicYearId, classroomScopeKey(classroomIds)] as const;
}

/** Turmas + contagens + listas auxiliares para filtros (persistido para offline). */
export async function fetchTeacherTurmasQuery(args: {
  academicYearId: string;
  classroomIds: string[];
}): Promise<TeacherTurmasQueryData> {
  const { academicYearId, classroomIds } = args;
  if (classroomIds.length === 0) {
    return { classrooms: [], courses: [], years: [] };
  }

  const classroomSelect = `id, name, grade_level, period, course_id, academic_year_id, school_id, homeroom_teacher_id,
                 courses(id, name), academic_years(id, label),
                 homeroom_teacher:profiles!classrooms_homeroom_teacher_id_fkey(id, full_name)`;

  const [
    classroomsRes,
    { data: cs, error: coursesError },
    { data: ys, error: yearsError },
    { data: enrollmentRows, error: enrollmentsError },
  ] = await Promise.all([
    supabase
      .from("classrooms")
      .select(classroomSelect)
      .eq("academic_year_id", academicYearId)
      .in("id", classroomIds)
      .order("name", { ascending: true }),
    supabase.from("courses").select("id, name").order("name"),
    supabase.from("academic_years").select("id, label, is_active").order("start_date", { ascending: true }),
    supabase
      .from("enrollments")
      .select("classroom_id")
      .eq("academic_year_id", academicYearId)
      .in("classroom_id", classroomIds)
      .neq("status", "CANCELLED"),
  ]);

  const aggregateError =
    classroomsRes.error ?? coursesError ?? yearsError ?? enrollmentsError;
  if (aggregateError) throw aggregateError;

  const list = classroomsRes.data ?? [];
  const studentCountByClass = new Map<string, number>();
  (enrollmentRows ?? []).forEach((e) => {
    if (e.classroom_id) {
      studentCountByClass.set(e.classroom_id, (studentCountByClass.get(e.classroom_id) ?? 0) + 1);
    }
  });

  const classrooms = (list as Record<string, unknown>[]).map((c) => ({
    ...c,
    studentCount: studentCountByClass.get(c.id as string) ?? 0,
  })) as TeacherTurmasClassroom[];

  const courseIds = new Set(classrooms.map((row) => row.course_id).filter(Boolean) as string[]);
  const filteredCourses = (cs ?? []).filter((course) => courseIds.has(course.id));

  return {
    classrooms,
    courses: filteredCourses,
    years: ys ?? [],
  };
}

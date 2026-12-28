import { supabase } from "@/integrations/supabase/client";

type Option = { id: string; name: string; period?: string | null };
export type TimeSlotRow = {
  id: string;
  shift: "MORNING" | "AFTERNOON" | "EVENING";
  start_time: string;
  end_time: string;
  position: number;
  is_break: boolean;
  label: string | null;
};
export type ScheduleRow = {
  id: string;
  classroom_id: string;
  subject_id: string | null;
  teacher_id: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  room: string | null;
  shift: "MORNING" | "AFTERNOON" | "EVENING" | null;
  notes: string | null;
};

/** Atividades extracurriculares (visíveis a todos; sem filtro de inscrição). */
export type ExtraActivitySchedule = {
  id: string;
  name: string;
  category: string;
  location: string | null;
  responsible: string | null;
  start_time: string | null;
  end_time: string | null;
  is_recurring: boolean;
  weekdays: number[];
  start_date: string | null;
  end_date: string | null;
  single_date: string | null;
};

type SubjectOpt = Option;
type TeacherOpt = Option & { subjectId?: string | null };

const trim5 = (t: string) => t?.slice(0, 5) ?? "";

const toDateKey = (s: string | null | undefined): string | null => {
  if (s == null || typeof s !== "string") return null;
  const x = s.trim();
  if (!x) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(x)) return x.slice(0, 10);
  return null;
};

const parseWeekdays = (raw: unknown): number[] => {
  if (raw == null || !Array.isArray(raw)) return [];
  const out = raw
    .map((x) => {
      const n = typeof x === "string" ? Number.parseInt(x, 10) : Number(x);
      return Number.isFinite(n) ? n : NaN;
    })
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 6);
  return [...new Set(out)].sort((a, b) => a - b);
};

/** A atividade ocorre neste dia de calendário? */
export function extraActivityOccursOn(activity: ExtraActivitySchedule, date: Date): boolean {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  if (activity.is_recurring) {
    if (!activity.weekdays.includes(date.getDay())) return false;
    const start = toDateKey(activity.start_date);
    const end = toDateKey(activity.end_date);
    if (start && key < start) return false;
    if (end && key > end) return false;
    return true;
  }
  return toDateKey(activity.single_date) === key;
}

export function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export type HorariosFetchScope = {
  isParent: boolean;
  parentClassroomIds: string[];
  isTeacher: boolean;
  teacherClassroomIds: string[];
  teacherProfileId: string | null;
  isStudent: boolean;
  studentClassroomId: string | null;
  studentSubjectIds: string[];
  studentTeacherIds: string[];
};

/** Aulas do professor autenticado (`schedules.teacher_id` = profile id). */
export function schedulesForTeacherProfile<T extends { teacher_id: string | null }>(
  schedules: T[],
  teacherProfileId: string | null | undefined,
): T[] {
  if (!teacherProfileId) return [];
  return schedules.filter((row) => row.teacher_id === teacherProfileId);
}

export type HorariosDataset = {
  classrooms: Option[];
  subjects: SubjectOpt[];
  teachers: TeacherOpt[];
  timeSlots: TimeSlotRow[];
  schedules: ScheduleRow[];
  extracurriculars: ExtraActivitySchedule[];
};

/** Dados paralelos dos horários (mesma lógica que a página usava em `loadAll`). */
export async function fetchHorariosDataset(
  schoolId: string,
  selectedYearId: string | null,
  scope: HorariosFetchScope,
): Promise<HorariosDataset> {
  let classroomsQuery = supabase
    .from("classrooms")
    .select("id, name, period")
    .eq("school_id", schoolId)
    .order("name");
  if (selectedYearId) classroomsQuery = classroomsQuery.eq("academic_year_id", selectedYearId);
  let activitiesQuery = supabase
    .from("extracurricular_activities")
    .select(
      "id, name, category, location, responsible, start_time, end_time, is_recurring, weekdays, start_date, end_date, single_date, academic_year_id",
    )
    .eq("school_id", schoolId)
    .order("name");
  if (selectedYearId) {
    activitiesQuery = activitiesQuery.or(`academic_year_id.eq.${selectedYearId},academic_year_id.is.null`);
  }

  const [classroomsRes, subjectsRes, teachersRes, slotsRes, schedulesRes, activitiesRes] = await Promise.all([
    classroomsQuery,
    supabase.from("subjects").select("id, name").eq("school_id", schoolId).order("name"),
    supabase
      .from("teachers")
      .select("id, profile_id, subject_id, profiles:profile_id ( full_name )")
      .eq("school_id", schoolId),
    supabase.from("school_time_slots").select("*").eq("school_id", schoolId).order("shift").order("position"),
    supabase.from("schedules").select("*").eq("school_id", schoolId),
    activitiesQuery,
  ]);

  let classroomList = (classroomsRes.data ?? []).map((c: Record<string, unknown>) => ({
    id: c.id as string,
    name: c.name as string,
    period: (c.period as string | null) ?? null,
  }));
  if (scope.isParent) {
    classroomList = classroomList.filter((c) => scope.parentClassroomIds.includes(c.id));
  }
  let scheduleRows = (schedulesRes.data ?? []).map((s: any) => ({
    id: s.id,
    classroom_id: s.classroom_id,
    subject_id: s.subject_id,
    teacher_id: s.teacher_id,
    day_of_week: s.day_of_week,
    start_time: trim5(s.start_time),
    end_time: trim5(s.end_time),
    room: s.room,
    shift: s.shift,
    notes: s.notes,
  }));
  if (scope.isTeacher) {
    scheduleRows = schedulesForTeacherProfile(scheduleRows, scope.teacherProfileId);
  }

  if (scope.isTeacher) {
    const teacherClassIds = new Set([
      ...scope.teacherClassroomIds,
      ...scheduleRows.map((row) => row.classroom_id).filter((id): id is string => !!id),
    ]);
    classroomList = classroomList.filter((c) => teacherClassIds.has(c.id));
  }
  if (scope.isStudent && scope.studentClassroomId) {
    classroomList = classroomList.filter((c) => c.id === scope.studentClassroomId);
  }

  let subjectList = (subjectsRes.data ?? []).map((s) => ({ id: s.id, name: s.name }));
  let teacherList = (teachersRes.data ?? [])
    .filter((t: { profile_id?: string | null }) => !!t.profile_id)
    .map((t: any) => ({
      id: t.profile_id as string,
      name: (t.profiles?.full_name as string) ?? "Sem nome",
      subjectId: (t.subject_id as string | null) ?? null,
    }));
  if (scope.isStudent) {
    const subjSet = new Set(scope.studentSubjectIds);
    const teachSet = new Set(scope.studentTeacherIds);
    subjectList = subjectList.filter((s) => subjSet.has(s.id));
    teacherList = teacherList.filter((t) => teachSet.has(t.id));
  }

  const extracurriculars: ExtraActivitySchedule[] = (activitiesRes.data ?? []).map((a: any) => ({
    id: a.id as string,
    name: (a.name as string) ?? "",
    category: (a.category as string) ?? "academico",
    location: (a.location as string | null) ?? null,
    responsible: (a.responsible as string | null) ?? null,
    start_time: a.start_time ? trim5(a.start_time) : null,
    end_time: a.end_time ? trim5(a.end_time) : null,
    is_recurring: !!a.is_recurring,
    weekdays: parseWeekdays(a.weekdays),
    start_date: toDateKey(a.start_date as string | null),
    end_date: toDateKey(a.end_date as string | null),
    single_date: toDateKey(a.single_date as string | null),
  }));

  return {
    classrooms: classroomList,
    subjects: subjectList,
    teachers: teacherList,
    timeSlots: (slotsRes.data ?? []).map((s: any) => ({
      id: s.id,
      shift: s.shift,
      start_time: trim5(s.start_time),
      end_time: trim5(s.end_time),
      position: s.position,
      is_break: s.is_break,
      label: s.label,
    })),
    schedules: scheduleRows,
    extracurriculars,
  };
}

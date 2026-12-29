/** Seg–Dom → 1–7, alinhado com `schedules.day_of_week`. */
export function scheduleDayOfWeek(date: Date): number {
  const js = date.getDay();
  return js === 0 ? 7 : js;
}

export function attendanceMapKey(
  studentId: string,
  dateIso: string,
  scheduleId?: string | null,
): string {
  return scheduleId ? `${studentId}__${dateIso}__${scheduleId}` : `${studentId}__${dateIso}`;
}

export function parseAttendanceMapKey(key: string): {
  studentId: string;
  dateIso: string;
  scheduleId: string | null;
} | null {
  const parts = key.split("__");
  if (parts.length < 2 || !parts[0] || !parts[1]) return null;
  return {
    studentId: parts[0],
    dateIso: parts[1],
    scheduleId: parts[2] ? parts[2] : null,
  };
}

export function normalizeScheduleId(scheduleId?: string | null): string | null {
  return scheduleId && scheduleId.trim() ? scheduleId : null;
}

type AttendanceLookupRow = {
  student_id: string;
  date: string;
  schedule_id?: string | null;
  status?: string | null;
  notes?: string | null;
};

const STATUS_RANK: Record<string, number> = {
  DISCIPLINARY: 5,
  ABSENT: 4,
  LATE: 3,
  JUSTIFIED: 2,
  PRESENT: 1,
};

function worstLessonRow<T extends AttendanceLookupRow>(rows: T[]): T | null {
  if (rows.length === 0) return null;
  return rows.reduce((worst, row) => {
    const prev = STATUS_RANK[String(worst.status ?? "").toUpperCase()] ?? 0;
    const next = STATUS_RANK[String(row.status ?? "").toUpperCase()] ?? 0;
    return next > prev ? row : worst;
  });
}

/** Célula da grelha: aula seleccionada, ou chamada diária com fallback de aulas nesse dia. */
export function lookupPresencasCell<T extends AttendanceLookupRow>(
  map: Record<string, T>,
  studentId: string,
  dateIso: string,
  scheduleId?: string | null,
): T | null {
  const lessonId = normalizeScheduleId(scheduleId);
  if (lessonId) {
    return map[attendanceMapKey(studentId, dateIso, lessonId)] ?? null;
  }
  const daily = map[attendanceMapKey(studentId, dateIso, null)];
  if (daily) return daily;
  const lessonRows = Object.values(map).filter(
    (row) => row.student_id === studentId && row.date === dateIso && !!row.schedule_id,
  );
  return worstLessonRow(lessonRows);
}

export type AttendanceStatRow = {
  date: string;
  status: string | null;
  notes?: string | null;
  student_id?: string | null;
  schedule_id?: string | null;
};

function collapseLessonRowsByStudentDate<T extends AttendanceStatRow>(rows: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.student_id ?? ""}__${row.date}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, row);
      continue;
    }
    const collapsed = worstLessonRow([prev, row]);
    if (collapsed) byKey.set(key, collapsed);
  }
  return [...byKey.values()];
}

/**
 * Um registo efectivo por aluno e dia: chamada diária quando existe;
 * senão agrega as aulas desse dia sem duplicar o mesmo dia.
 */
export function attendanceRowsForDayStats<T extends AttendanceStatRow>(rows: T[]): T[] {
  const daily: T[] = [];
  const lesson: T[] = [];
  for (const row of rows) {
    if (normalizeScheduleId(row.schedule_id)) lesson.push(row);
    else daily.push(row);
  }
  const dailyKeys = new Set(daily.map((row) => `${row.student_id ?? ""}__${row.date}`));
  const lessonOnly = collapseLessonRowsByStudentDate(
    lesson.filter((row) => !dailyKeys.has(`${row.student_id ?? ""}__${row.date}`)),
  );
  return [...daily, ...lessonOnly];
}

export function attendanceDayStatsKey(row: AttendanceStatRow): string {
  return `${row.student_id ?? ""}__${row.date}`;
}

export type AttendanceScheduleOption = {
  id: string;
  day_of_week: number;
  teacher_id: string | null;
};

export type TeacherClassroomDaySchedule = {
  classroom_id?: string | null;
  day_of_week: number;
  teacher_id: string | null;
};

/** True quando o professor tem pelo menos uma aula nessa turma no dia da data. */
export function teacherTeachesClassroomOnDate(
  schedules: readonly TeacherClassroomDaySchedule[],
  teacherId: string | null | undefined,
  classroomId: string | null | undefined,
  date: Date,
): boolean {
  if (!teacherId || !classroomId) return false;
  const dow = scheduleDayOfWeek(date);
  return schedules.some(
    (row) =>
      row.teacher_id === teacherId &&
      row.classroom_id === classroomId &&
      row.day_of_week === dow,
  );
}

export function filterAttendanceSchedules<T extends AttendanceScheduleOption>(opts: {
  schedules: T[];
  isTeacher: boolean;
  teacherId?: string | null;
  native: boolean;
  selectedDay?: Date | null;
}): T[] {
  let list = opts.schedules;
  if (opts.isTeacher && opts.teacherId) {
    list = list.filter((row) => row.teacher_id === opts.teacherId);
  }
  if (opts.native && opts.selectedDay) {
    const dow = scheduleDayOfWeek(opts.selectedDay);
    list = list.filter((row) => row.day_of_week === dow);
  }
  return list;
}

/** Professor com uma aula no recorte actual: pré-selecciona. Com duas ou mais: fica em chamada diária até escolher. */
export function defaultTeacherPeriodScheduleId(
  visibleSchedules: Array<{ id: string }>,
  isTeacher: boolean,
): string {
  if (isTeacher && visibleSchedules.length === 1) return visibleSchedules[0]!.id;
  return "";
}

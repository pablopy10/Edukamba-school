type SchemaError = {
  code?: string | null;
  message?: string | null;
} | null;

const STORAGE_KEY = "edukamba.attendance.subject_id";

function readStoredAvailability(): boolean | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const value = sessionStorage.getItem(STORAGE_KEY);
    if (value === "0") return false;
    if (value === "1") return true;
  } catch {
    /* ignore quota / private mode */
  }
  return null;
}

function writeStoredAvailability(available: boolean): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(STORAGE_KEY, available ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
}

let attendanceSubjectColumnAvailable: boolean | null = readStoredAvailability();

export function isMissingAttendanceSubjectColumn(error: SchemaError): boolean {
  const message = error?.message ?? "";
  return (
    error?.code === "42703" ||
    error?.code === "PGRST204" ||
    /attendance\.subject_id/i.test(message) ||
    /'subject_id' column of 'attendance'/i.test(message) ||
    /relationship between 'attendance' and 'subjects'/i.test(message)
  );
}

export function attendanceSubjectColumnKnownMissing(): boolean {
  return attendanceSubjectColumnAvailable === false;
}

export function markAttendanceSubjectColumnMissing(): void {
  attendanceSubjectColumnAvailable = false;
  writeStoredAvailability(false);
}

export function markAttendanceSubjectColumnPresent(): void {
  attendanceSubjectColumnAvailable = true;
  writeStoredAvailability(true);
}

export function omitAttendanceSubjectId<T extends Record<string, unknown>>(payload: T): Omit<T, "subject_id"> {
  const { subject_id: _subjectId, ...rest } = payload;
  return rest;
}

export function attendanceWritePayload<T extends Record<string, unknown>>(payload: T): T | Omit<T, "subject_id"> {
  return attendanceSubjectColumnKnownMissing() ? omitAttendanceSubjectId(payload) : payload;
}

export function attendanceSelectColumns(includeSubject: boolean): string {
  return includeSubject
    ? "id, student_id, date, status, notes, schedule_id, subject_id"
    : "id, student_id, date, status, notes, schedule_id";
}

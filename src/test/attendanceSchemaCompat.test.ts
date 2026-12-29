import { describe, expect, it } from "vitest";
import {
  attendanceWritePayload,
  isMissingAttendanceSubjectColumn,
  markAttendanceSubjectColumnMissing,
  omitAttendanceSubjectId,
} from "@/lib/attendanceSchemaCompat";

describe("attendanceSchemaCompat", () => {
  it("detects missing attendance.subject_id errors from Postgres and PostgREST", () => {
    expect(
      isMissingAttendanceSubjectColumn({
        code: "42703",
        message: "column attendance.subject_id does not exist",
      }),
    ).toBe(true);
    expect(
      isMissingAttendanceSubjectColumn({
        code: "PGRST204",
        message: "Could not find the 'subject_id' column of 'attendance' in the schema cache",
      }),
    ).toBe(true);
    expect(isMissingAttendanceSubjectColumn({ code: "42501", message: "permission denied" })).toBe(false);
  });

  it("omits subject_id from writes after the column is known to be missing", () => {
    expect(omitAttendanceSubjectId({ schedule_id: "sch-1", subject_id: "sub-1" })).toEqual({
      schedule_id: "sch-1",
    });
    markAttendanceSubjectColumnMissing();
    expect(attendanceWritePayload({ schedule_id: "sch-1", subject_id: "sub-1" })).toEqual({
      schedule_id: "sch-1",
    });
  });
});


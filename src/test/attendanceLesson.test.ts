import { describe, expect, it } from "vitest";
import {
  attendanceMapKey,
  attendanceRowsForDayStats,
  defaultTeacherPeriodScheduleId,
  filterAttendanceSchedules,
  lookupPresencasCell,
  parseAttendanceMapKey,
  scheduleDayOfWeek,
  teacherTeachesClassroomOnDate,
} from "@/lib/attendanceLesson";

describe("attendanceLesson", () => {
  it("uses a daily key without schedule and a lesson key with schedule", () => {
    expect(attendanceMapKey("s1", "2026-12-29")).toBe("s1__2026-12-29");
    expect(attendanceMapKey("s1", "2026-12-29", "sch-math")).toBe("s1__2026-12-29__sch-math");
    expect(parseAttendanceMapKey("s1__2026-12-29")).toEqual({
      studentId: "s1",
      dateIso: "2026-12-29",
      scheduleId: null,
    });
    expect(parseAttendanceMapKey("s1__2026-12-29__sch-pt")).toEqual({
      studentId: "s1",
      dateIso: "2026-12-29",
      scheduleId: "sch-pt",
    });
  });

  it("maps Monday to school day 1", () => {
    expect(scheduleDayOfWeek(new Date(2026, 11, 28))).toBe(1);
    expect(scheduleDayOfWeek(new Date(2026, 11, 27))).toBe(7);
  });

  it("keeps daily and two lesson records for the same student and day", () => {
    const map = {
      [attendanceMapKey("s1", "2026-12-29")]: {
        student_id: "s1",
        date: "2026-12-29",
        schedule_id: null,
        status: "PRESENT",
      },
      [attendanceMapKey("s1", "2026-12-29", "sch-math")]: {
        student_id: "s1",
        date: "2026-12-29",
        schedule_id: "sch-math",
        status: "ABSENT",
      },
      [attendanceMapKey("s1", "2026-12-29", "sch-pt")]: {
        student_id: "s1",
        date: "2026-12-29",
        schedule_id: "sch-pt",
        status: "PRESENT",
      },
    };

    expect(lookupPresencasCell(map, "s1", "2026-12-29", null)?.status).toBe("PRESENT");
    expect(lookupPresencasCell(map, "s1", "2026-12-29", "sch-math")?.status).toBe("ABSENT");
    expect(lookupPresencasCell(map, "s1", "2026-12-29", "sch-pt")?.status).toBe("PRESENT");
  });

  it("does not count the same day twice when daily and lesson absences coexist", () => {
    const rows = attendanceRowsForDayStats([
      { student_id: "s1", date: "2026-12-29", schedule_id: null, status: "ABSENT" },
      { student_id: "s1", date: "2026-12-29", schedule_id: "sch-math", status: "ABSENT" },
      { student_id: "s1", date: "2026-12-29", schedule_id: "sch-pt", status: "PRESENT" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("ABSENT");
  });

  it("auto-selects the only teacher lesson and requires a choice when there are two", () => {
    const monday = new Date(2026, 11, 28);
    const schedules = [
      { id: "math", day_of_week: 1, teacher_id: "t1" },
      { id: "pt", day_of_week: 1, teacher_id: "t1" },
      { id: "hist", day_of_week: 1, teacher_id: "t2" },
      { id: "math-tue", day_of_week: 2, teacher_id: "t1" },
    ];

    const oneLessonTeacher = filterAttendanceSchedules({
      schedules: schedules.filter((row) => row.id === "math" || row.id === "hist"),
      isTeacher: true,
      teacherId: "t1",
      native: true,
      selectedDay: monday,
    });
    expect(oneLessonTeacher.map((row) => row.id)).toEqual(["math"]);
    expect(defaultTeacherPeriodScheduleId(oneLessonTeacher, true)).toBe("math");

    const twoLessonTeacher = filterAttendanceSchedules({
      schedules,
      isTeacher: true,
      teacherId: "t1",
      native: true,
      selectedDay: monday,
    });
    expect(twoLessonTeacher.map((row) => row.id)).toEqual(["math", "pt"]);
    expect(defaultTeacherPeriodScheduleId(twoLessonTeacher, true)).toBe("");

    const adminMonday = filterAttendanceSchedules({
      schedules,
      isTeacher: false,
      native: true,
      selectedDay: monday,
    });
    expect(adminMonday.map((row) => row.id)).toEqual(["math", "pt", "hist"]);
    expect(defaultTeacherPeriodScheduleId(adminMonday, false)).toBe("");
  });

  it("lets a teacher mark only the weekdays they teach that class", () => {
    const monday = new Date(2026, 11, 28);
    const tuesday = new Date(2026, 11, 29);
    const schedules = [
      { classroom_id: "c5a", day_of_week: 1, teacher_id: "t1" },
      { classroom_id: "c5a", day_of_week: 1, teacher_id: "t2" },
      { classroom_id: "c6b", day_of_week: 2, teacher_id: "t1" },
    ];

    expect(teacherTeachesClassroomOnDate(schedules, "t1", "c5a", monday)).toBe(true);
    expect(teacherTeachesClassroomOnDate(schedules, "t1", "c5a", tuesday)).toBe(false);
    expect(teacherTeachesClassroomOnDate(schedules, "t1", "c6b", tuesday)).toBe(true);
    expect(teacherTeachesClassroomOnDate(schedules, "t1", null, monday)).toBe(false);
  });

  it("collapses lesson-only days to one effective record", () => {
    const rows = attendanceRowsForDayStats([
      { student_id: "s1", date: "2026-12-29", schedule_id: "sch-math", status: "PRESENT" },
      { student_id: "s1", date: "2026-12-29", schedule_id: "sch-pt", status: "ABSENT" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("ABSENT");
  });
});

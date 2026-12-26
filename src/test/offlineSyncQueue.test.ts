import { describe, expect, it } from "vitest";
import {
  coalesceAttendancePendingQueue,
  coalesceGradePendingQueue,
  dropUnsyncablePendingEntries,
  pendingEntryHasNonUuidRowFilter,
} from "@/lib/offlineSyncQueue";
import type { PendingSyncEntry } from "@/lib/pendingSyncStorage";

const attendanceUrl = "https://example.supabase.co/rest/v1/attendance";
const gradesUrl = "https://example.supabase.co/rest/v1/grades";

function entry(partial: Partial<PendingSyncEntry> & Pick<PendingSyncEntry, "url" | "method">): PendingSyncEntry {
  return {
    body: null,
    createdAt: 1,
    ...partial,
  };
}

describe("offlineSyncQueue", () => {
  it("detects PATCH/DELETE with temporary row ids", () => {
    expect(
      pendingEntryHasNonUuidRowFilter(
        entry({
          url: `${attendanceUrl}?id=eq.offline-abc`,
          method: "PATCH",
          body: JSON.stringify({ status: "ABSENT" }),
        }),
      ),
    ).toBe(true);
    expect(
      pendingEntryHasNonUuidRowFilter(
        entry({
          url: `${attendanceUrl}?id=eq.11111111-1111-4111-8111-111111111111`,
          method: "PATCH",
          body: JSON.stringify({ status: "ABSENT" }),
        }),
      ),
    ).toBe(false);
  });

  it("merges a later offline attendance change into the pending POST", () => {
    const queue = [
      entry({
        url: attendanceUrl,
        method: "POST",
        body: JSON.stringify({ student_id: "s1", date: "2026-12-26", status: "PRESENT" }),
      }),
      entry({
        url: `${attendanceUrl}?id=eq.offline-1`,
        method: "PATCH",
        createdAt: 2,
        body: JSON.stringify({ status: "ABSENT" }),
      }),
    ];

    const next = coalesceAttendancePendingQueue(queue, {
      studentId: "s1",
      dateIso: "2026-12-26",
      tempId: "offline-1",
      nextBody: { student_id: "s1", date: "2026-12-26", status: "ABSENT" },
      attendanceUrl,
    });

    expect(next).toHaveLength(1);
    expect(next[0].method).toBe("POST");
    expect(JSON.parse(next[0].body ?? "{}").status).toBe("ABSENT");
  });

  it("drops invalid queued filters so flush is not blocked", () => {
    const queue = [
      entry({
        url: attendanceUrl,
        method: "POST",
        body: JSON.stringify({ student_id: "s1", date: "2026-12-26", status: "PRESENT" }),
      }),
      entry({
        url: `${attendanceUrl}?id=eq.offline-1`,
        method: "DELETE",
        createdAt: 2,
      }),
    ];
    expect(dropUnsyncablePendingEntries(queue)).toHaveLength(1);
  });

  it("rewrites an offline grade POST instead of skipping the update", () => {
    const queue = [
      entry({
        url: gradesUrl,
        method: "POST",
        body: JSON.stringify({ student_id: "s1", assessment_id: "a1", score: 10 }),
      }),
    ];
    const next = coalesceGradePendingQueue(queue, {
      studentId: "s1",
      assessmentId: "a1",
      tempId: "offline-g1",
      nextBody: { student_id: "s1", assessment_id: "a1", score: 14, teacher_comment: null },
      gradesUrl,
    });
    expect(JSON.parse(next[0].body ?? "{}").score).toBe(14);
  });
});

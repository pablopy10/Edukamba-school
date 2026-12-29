import type { PendingSyncEntry } from "@/lib/pendingSyncStorage";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPersistedRowId(id: string | null | undefined): boolean {
  return !!id && UUID_RE.test(id);
}

/** IDs gerados no cliente enquanto o registo ainda não existe no servidor. */
export function isLocalTempRowId(id: string | null | undefined): boolean {
  return !!id && (id.startsWith("offline-") || id.startsWith("pending-"));
}

function tableFromUrl(rawUrl: string): string | null {
  try {
    const pathname = new URL(rawUrl).pathname.replace(/\/+$/, "");
    const m = /^\/rest\/v1\/([^/?]+)$/i.exec(pathname);
    return m?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

function parseJsonObject(body: string | null): Record<string, unknown> | null {
  if (!body) return null;
  try {
    const parsed = JSON.parse(body) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function readIdFilter(rawUrl: string): { kind: "eq" | "in"; ids: string[] } | null {
  try {
    const id = new URL(rawUrl).searchParams.get("id");
    if (!id) return null;
    if (id.startsWith("eq.")) return { kind: "eq", ids: [decodeURIComponent(id.slice(3))] };
    if (id.startsWith("in.(") && id.endsWith(")")) {
      const inner = id.slice(4, -1);
      return {
        kind: "in",
        ids: inner.split(",").map((part) => decodeURIComponent(part.trim())).filter(Boolean),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** PATCH/DELETE com `offline-…` ou outro id que o Postgres rejeita (HTTP 400) e trava a fila. */
export function pendingEntryHasNonUuidRowFilter(entry: PendingSyncEntry): boolean {
  if (entry.method !== "PATCH" && entry.method !== "DELETE") return false;
  const filter = readIdFilter(entry.url);
  if (!filter || filter.ids.length === 0) return false;
  return filter.ids.some((id) => !isPersistedRowId(id));
}

function scheduleIdFromBody(body: Record<string, unknown> | null): string | null {
  const value = body?.schedule_id;
  return typeof value === "string" && value.trim() ? value : null;
}

function attendancePostMatches(
  entry: PendingSyncEntry,
  studentId: string,
  dateIso: string,
  scheduleId?: string | null,
): boolean {
  if (entry.method !== "POST" || tableFromUrl(entry.url) !== "attendance") return false;
  const body = parseJsonObject(entry.body);
  const wantSchedule = scheduleId && scheduleId.trim() ? scheduleId : null;
  return (
    body?.student_id === studentId &&
    body?.date === dateIso &&
    scheduleIdFromBody(body) === wantSchedule
  );
}

function gradePostMatches(
  entry: PendingSyncEntry,
  studentId: string,
  assessmentId: string,
): boolean {
  if (entry.method !== "POST" || tableFromUrl(entry.url) !== "grades") return false;
  const body = parseJsonObject(entry.body);
  return body?.student_id === studentId && body?.assessment_id === assessmentId;
}

function withMergedBody(entry: PendingSyncEntry, patch: Record<string, unknown>): PendingSyncEntry {
  const body = parseJsonObject(entry.body) ?? {};
  return { ...entry, body: JSON.stringify({ ...body, ...patch }) };
}

/**
 * Enquanto a presença ainda só existe na fila (id temporário), actualiza ou remove o POST
 * em vez de enfileirar PATCH/DELETE com um UUID inválido.
 */
export function coalesceAttendancePendingQueue(
  queue: PendingSyncEntry[],
  opts: {
    studentId: string;
    dateIso: string;
    scheduleId?: string | null;
    tempId?: string | null;
    nextBody: Record<string, unknown> | null;
    attendanceUrl: string;
  },
): PendingSyncEntry[] {
  const { studentId, dateIso, tempId, nextBody, attendanceUrl } = opts;
  const scheduleId =
    opts.scheduleId !== undefined
      ? opts.scheduleId && opts.scheduleId.trim()
        ? opts.scheduleId
        : null
      : typeof nextBody?.schedule_id === "string" && nextBody.schedule_id.trim()
        ? nextBody.schedule_id
        : null;
  let foundPost = false;
  const next: PendingSyncEntry[] = [];

  for (const entry of queue) {
    const mentionsTemp =
      !!tempId && (entry.url.includes(tempId) || entry.url.includes(encodeURIComponent(tempId)));
    if (mentionsTemp) continue;

    if (attendancePostMatches(entry, studentId, dateIso, scheduleId)) {
      foundPost = true;
      if (nextBody) next.push(withMergedBody(entry, nextBody));
      continue;
    }
    next.push(entry);
  }

  if (!foundPost && nextBody) {
    next.push({
      url: attendanceUrl,
      method: "POST",
      body: JSON.stringify(nextBody),
      createdAt: Date.now(),
    });
  }

  return next.sort((a, b) => a.createdAt - b.createdAt);
}

export function coalesceGradePendingQueue(
  queue: PendingSyncEntry[],
  opts: {
    studentId: string;
    assessmentId: string;
    tempId?: string | null;
    nextBody: Record<string, unknown> | null;
    gradesUrl: string;
  },
): PendingSyncEntry[] {
  const { studentId, assessmentId, tempId, nextBody, gradesUrl } = opts;
  let foundPost = false;
  const next: PendingSyncEntry[] = [];

  for (const entry of queue) {
    const mentionsTemp =
      !!tempId && (entry.url.includes(tempId) || entry.url.includes(encodeURIComponent(tempId)));
    if (mentionsTemp) continue;

    if (gradePostMatches(entry, studentId, assessmentId)) {
      foundPost = true;
      if (nextBody) next.push(withMergedBody(entry, nextBody));
      continue;
    }
    next.push(entry);
  }

  if (!foundPost && nextBody) {
    next.push({
      url: gradesUrl,
      method: "POST",
      body: JSON.stringify(nextBody),
      createdAt: Date.now(),
    });
  }

  return next.sort((a, b) => a.createdAt - b.createdAt);
}

/** Remove pedidos que nunca podem ser aceites pelo servidor, para a fila não ficar presa. */
export function dropUnsyncablePendingEntries(queue: PendingSyncEntry[]): PendingSyncEntry[] {
  return queue.filter((entry) => !pendingEntryHasNonUuidRowFilter(entry));
}

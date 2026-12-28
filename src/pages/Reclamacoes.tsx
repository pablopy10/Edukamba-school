import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle, MessageSquarePlus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isMobileAppExperience, showPageKpiCards } from "@/lib/nativeApp";
import { NativeListRow } from "@/components/native/NativeListRow";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { canManageSchoolComplaints } from "@/lib/schoolStaffRoles";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import { dateLocaleTag } from "@/lib/i18nDateLocale";

type ComplaintStatus = "OPEN" | "IN_REVIEW" | "RESOLVED" | "REJECTED";
type TargetType = "STUDENT" | "TEACHER" | "STAFF";
type Severity = "LOW" | "NORMAL" | "HIGH";

type ComplaintRow = {
  id: string;
  school_id: string | null;
  reporter_id: string | null;
  subject: string;
  description: string | null;
  kind: string;
  severity: Severity;
  status: ComplaintStatus;
  target_type: TargetType;
  created_at: string;
  target_student: { full_name: string | null } | null;
  target_profile: { full_name: string | null } | null;
  reporter: { full_name: string | null } | null;
};

type NoteRow = {
  id: string;
  body: string;
  created_at: string;
  author_id: string;
  author?: { full_name: string | null } | null;
};

const statusClass: Record<ComplaintStatus, string> = {
  OPEN: "bg-pastel-yellow text-pastel-yellow-foreground",
  IN_REVIEW: "bg-pastel-blue text-pastel-blue-foreground",
  RESOLVED: "bg-pastel-green text-pastel-green-foreground",
  REJECTED: "bg-muted text-muted-foreground",
};

const Reclamacoes = () => {
  const { t, i18n } = useTranslation("pages", { keyPrefix: "reclamacoes" });
  const [searchParams, setSearchParams] = useSearchParams();
  const locale = dateLocaleTag(i18n.language);
  const native = isMobileAppExperience();

  const [rows, setRows] = useState<ComplaintRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<ComplaintStatus | "all">("all");
  const [kindFilter, setKindFilter] = useState<"all" | "COMPLAINT" | "PRAISE">("all");
  const [search, setSearch] = useState("");

  const [selected, setSelected] = useState<ComplaintRow | null>(null);
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState<ComplaintStatus>("OPEN");
  const [saving, setSaving] = useState(false);

  const canManage = canManageSchoolComplaints(role);

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" });

  const kindLabel = (kind: string) => {
    const k = kind.trim().toUpperCase();
    if (k === "PRAISE" || k === "COMPLIMENT") return t("kinds.PRAISE");
    if (k === "COMPLAINT") return t("kinds.COMPLAINT");
    return t("kinds.other");
  };

  const targetName = (r: ComplaintRow) =>
    r.target_type === "STUDENT"
      ? r.target_student?.full_name
      : r.target_profile?.full_name;

  const loadAll = useCallback(async () => {
    setLoading(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }
    setUserId(user.id);
    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id, role")
      .eq("id", user.id)
      .maybeSingle();
    const sid = effectiveSchoolIdFromProfile(profile);
    setSchoolId(sid);
    setRole(profile?.role ?? null);
    if (!sid) {
      setLoading(false);
      return;
    }

    const manage = canManageSchoolComplaints(profile?.role);
    let q = supabase
      .from("complaints")
      .select(
        "id, school_id, reporter_id, subject, description, kind, severity, status, target_type, created_at, target_student:students!complaints_target_student_id_fkey(full_name), target_profile:profiles!complaints_target_profile_id_fkey(full_name), reporter:profiles!complaints_reporter_id_fkey(full_name)",
      )
      .eq("school_id", sid)
      .order("created_at", { ascending: false });
    if (!manage) {
      q = q.eq("reporter_id", user.id);
    }

    const { data, error } = await q;
    if (error) {
      toast({ title: t("toast_load_error"), description: error.message, variant: "destructive" });
      setLoading(false);
      return;
    }
    setRows((data ?? []) as unknown as ComplaintRow[]);
    setLoading(false);
  }, [t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openDetail = useCallback(
    async (row: ComplaintRow) => {
      setSelected(row);
      setStatusDraft(row.status);
      setNoteDraft("");
      setNotesLoading(true);
      const { data, error } = await supabase
        .from("complaint_notes")
        .select("id, body, created_at, author_id, author:profiles!complaint_notes_author_id_fkey(full_name)")
        .eq("complaint_id", row.id)
        .order("created_at", { ascending: true });
      if (error) {
        toast({ title: t("toast_error"), description: error.message, variant: "destructive" });
        setNotes([]);
      } else {
        setNotes((data ?? []) as unknown as NoteRow[]);
      }
      setNotesLoading(false);
    },
    [t],
  );

  useEffect(() => {
    const deepId = searchParams.get("id");
    if (!deepId || loading || rows.length === 0) return;
    const hit = rows.find((r) => r.id === deepId);
    if (hit && selected?.id !== hit.id) {
      void openDetail(hit);
    }
  }, [searchParams, loading, rows, selected?.id, openDetail]);

  const closeDetail = () => {
    setSelected(null);
    setNotes([]);
    setNoteDraft("");
    if (searchParams.has("id")) {
      const next = new URLSearchParams(searchParams);
      next.delete("id");
      setSearchParams(next, { replace: true });
    }
  };

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (kindFilter !== "all") {
        const k = r.kind.trim().toUpperCase();
        if (kindFilter === "PRAISE") {
          if (k !== "PRAISE" && k !== "COMPLIMENT") return false;
        } else if (k !== "COMPLAINT") {
          return false;
        }
      }
      const q = search.trim().toLowerCase();
      if (q) {
        const hay = `${r.subject} ${r.description ?? ""} ${targetName(r) ?? ""} ${r.reporter?.full_name ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, statusFilter, kindFilter, search]);

  const resetKey = [search, statusFilter, kindFilter].join("|");
  const { paged, pageFrom, pageTo, page, totalPages, goPrev, goNext, canPrev, canNext } =
    useClientPagination(filtered, resetKey);

  const stats = useMemo(
    () => ({
      total: filtered.length,
      open: filtered.filter((r) => r.status === "OPEN").length,
      inReview: filtered.filter((r) => r.status === "IN_REVIEW").length,
      resolved: filtered.filter((r) => r.status === "RESOLVED").length,
    }),
    [filtered],
  );

  const saveStatus = async (next: ComplaintStatus) => {
    if (!selected || !canManage) return;
    setSaving(true);
    const { error } = await supabase.from("complaints").update({ status: next }).eq("id", selected.id);
    setSaving(false);
    if (error) {
      toast({ title: t("toast_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: t("toast_status_updated") });
    setStatusDraft(next);
    setSelected({ ...selected, status: next });
    setRows((prev) => prev.map((r) => (r.id === selected.id ? { ...r, status: next } : r)));
  };

  const addNote = async () => {
    if (!selected || !canManage || !schoolId || !userId) return;
    const body = noteDraft.trim();
    if (!body) return;
    setSaving(true);
    const { data, error } = await supabase
      .from("complaint_notes")
      .insert({
        complaint_id: selected.id,
        school_id: schoolId,
        author_id: userId,
        body,
      })
      .select("id, body, created_at, author_id")
      .maybeSingle();
    setSaving(false);
    if (error) {
      toast({ title: t("toast_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: t("toast_note_added") });
    setNoteDraft("");
    if (data) {
      setNotes((prev) => [
        ...prev,
        { ...data, author: { full_name: t("dialog.you") } },
      ]);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-foreground">
            <AlertTriangle className="h-7 w-7 text-primary" />
            {t("title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {canManage ? t("subtitle") : t("subtitle_reporter")}
          </p>
        </div>

        {showPageKpiCards() && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: t("stat_total"), value: stats.total },
              { label: t("stat_open"), value: stats.open },
              { label: t("stat_in_review"), value: stats.inReview },
              { label: t("stat_resolved"), value: stats.resolved },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl bg-card p-5 shadow-card">
                <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
                <p className="mt-2 text-3xl font-bold text-foreground">{s.value}</p>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("search_placeholder")}
                className="h-11 w-full rounded-full border border-border bg-background pl-10 pr-4 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">{t("filter_status")}</span>
              <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as ComplaintStatus | "all")}>
                <SelectTrigger className="h-10 w-[160px] rounded-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("all")}</SelectItem>
                  {(["OPEN", "IN_REVIEW", "RESOLVED", "REJECTED"] as const).map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(`statuses.${s}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">{t("filter_kind")}</span>
              <Select value={kindFilter} onValueChange={(v) => setKindFilter(v as typeof kindFilter)}>
                <SelectTrigger className="h-10 w-[150px] rounded-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("all")}</SelectItem>
                  <SelectItem value="COMPLAINT">{t("kinds.COMPLAINT")}</SelectItem>
                  <SelectItem value="PRAISE">{t("kinds.PRAISE")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
          {loading ? (
            <p className="p-8 text-sm text-muted-foreground">{t("loading")}</p>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <>
              {native ? (
                <div className="flex flex-col gap-3 p-4">
                  {paged.map((r) => (
                    <NativeListRow
                      key={r.id}
                      title={r.subject}
                      detail={`${targetName(r) ?? t("em_dash")} · ${t(`statuses.${r.status}`)}`}
                      onClick={() => void openDetail(r)}
                    />
                  ))}
                </div>
              ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">{t("col_subject")}</th>
                      <th className="px-4 py-3 font-medium">{t("col_target")}</th>
                      {canManage && <th className="px-4 py-3 font-medium">{t("col_reporter")}</th>}
                      <th className="px-4 py-3 font-medium">{t("col_status")}</th>
                      <th className="px-4 py-3 font-medium">{t("col_date")}</th>
                      <th className="px-4 py-3 font-medium text-right">{t("col_actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.map((r) => (
                      <tr key={r.id} className="border-t border-border">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-foreground">{r.subject}</p>
                          <p className="text-xs text-muted-foreground">{kindLabel(r.kind)}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-foreground">{targetName(r) ?? t("em_dash")}</p>
                          <p className="text-xs text-muted-foreground">{t(`targets.${r.target_type}`)}</p>
                        </td>
                        {canManage && (
                          <td className="px-4 py-3 text-foreground">
                            {r.reporter?.full_name ?? t("em_dash")}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                              statusClass[r.status],
                            )}
                          >
                            {t(`statuses.${r.status}`)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{formatDate(r.created_at)}</td>
                        <td className="px-4 py-3 text-right">
                          <Button type="button" size="sm" variant="outline" onClick={() => void openDetail(r)}>
                            {t("open")}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
              <ListPaginationFooter
                pageFrom={pageFrom}
                pageTo={pageTo}
                total={filtered.length}
                currentPage={page}
                totalPages={totalPages}
                onPrev={goPrev}
                onNext={goNext}
                canPrev={canPrev}
                canNext={canNext}
              />
            </>
          )}
        </div>
      </div>

      <Dialog open={!!selected} onOpenChange={(o) => !o && closeDetail()}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.subject}</DialogTitle>
              </DialogHeader>

              <div className="flex flex-col gap-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{t("dialog.meta_kind")}</p>
                    <p className="text-sm text-foreground">{kindLabel(selected.kind)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{t("dialog.meta_severity")}</p>
                    <p className="text-sm text-foreground">{t(`severities.${selected.severity}`)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{t("dialog.meta_target")}</p>
                    <p className="text-sm text-foreground">
                      {targetName(selected) ?? t("em_dash")} · {t(`targets.${selected.target_type}`)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{t("dialog.meta_reporter")}</p>
                    <p className="text-sm text-foreground">{selected.reporter?.full_name ?? t("em_dash")}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{t("dialog.meta_created")}</p>
                    <p className="text-sm text-foreground">{formatDate(selected.created_at)}</p>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-muted-foreground">{t("dialog.description")}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                    {selected.description?.trim() || t("dialog.no_description")}
                  </p>
                </div>

                {canManage ? (
                  <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
                    <p className="text-sm font-semibold text-foreground">{t("dialog.status_label")}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={statusDraft}
                        onValueChange={(v) => setStatusDraft(v as ComplaintStatus)}
                      >
                        <SelectTrigger className="w-full sm:w-[200px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(["OPEN", "IN_REVIEW", "RESOLVED", "REJECTED"] as const).map((s) => (
                            <SelectItem key={s} value={s}>
                              {t(`statuses.${s}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        disabled={saving || statusDraft === selected.status}
                        onClick={() => void saveStatus(statusDraft)}
                      >
                        {t("dialog.save_status")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={saving || selected.status === "IN_REVIEW"}
                        onClick={() => void saveStatus("IN_REVIEW")}
                      >
                        {t("dialog.mark_in_review")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={saving || selected.status === "RESOLVED"}
                        onClick={() => void saveStatus("RESOLVED")}
                      >
                        {t("dialog.mark_resolved")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{t("dialog.status_label")}</p>
                    <span
                      className={cn(
                        "mt-1 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                        statusClass[selected.status],
                      )}
                    >
                      {t(`statuses.${selected.status}`)}
                    </span>
                  </div>
                )}

                <div className="flex flex-col gap-3">
                  <p className="text-sm font-semibold text-foreground">{t("dialog.notes_title")}</p>
                  {notesLoading ? (
                    <p className="text-sm text-muted-foreground">{t("loading")}</p>
                  ) : notes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("dialog.notes_empty")}</p>
                  ) : (
                    <ul className="flex flex-col gap-3">
                      {notes.map((n) => (
                        <li key={n.id} className="rounded-xl bg-muted/40 px-4 py-3">
                          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              {n.author?.full_name ?? t("em_dash")}
                            </span>
                            <span className="text-[11px] text-muted-foreground">{formatDate(n.created_at)}</span>
                          </div>
                          <p className="whitespace-pre-wrap text-sm text-foreground">{n.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}

                  {canManage && (
                    <div className="flex flex-col gap-2">
                      <Textarea
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder={t("dialog.note_placeholder")}
                        rows={3}
                        maxLength={4000}
                      />
                      <Button
                        type="button"
                        className="gap-2 self-end"
                        disabled={saving || !noteDraft.trim()}
                        onClick={() => void addNote()}
                      >
                        <MessageSquarePlus className="h-4 w-4" />
                        {t("dialog.add_note")}
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDetail}>
                  {t("dialog.close")}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default Reclamacoes;

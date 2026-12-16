import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Users, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { ActivityRow } from "./ActivityFormDialog";
import { useTranslation } from "react-i18next";

type Student = { id: string; full_name: string; classroom_id: string | null; classroom?: { name: string | null } | null };
type Enrollment = { id: string; student_id: string; status: string };

const ALL_CLASSES = "__ALL__";
const NO_CLASS = "__NONE__";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activity: ActivityRow | null;
  /** Lista para escolher atividade quando o diálogo abre sem uma pré-seleccionada. */
  activities?: ActivityRow[];
  schoolId: string | null;
  canEdit: boolean;
  isParent?: boolean;
  childIds?: string[];
  /** Quando definido (ex.: diretor de turma), restringe alunos a esta lista. */
  restrictStudentIds?: string[];
  /** Existe regra avançada (activity_charge_rules) — geração preferida pelo RPC. */
  hasChargeRule?: boolean;
  /** Mapa activityId → tem regra (quando a actividade é escolhida no diálogo). */
  activitiesWithRules?: Set<string> | ReadonlySet<string>;
  onViewCharges?: () => void;
};

export function EnrollmentManagerDialog({
  open,
  onOpenChange,
  activity,
  activities = [],
  schoolId,
  canEdit,
  isParent,
  childIds,
  restrictStudentIds,
  hasChargeRule = false,
  activitiesWithRules,
  onViewCharges,
}: Props) {
  const { t } = useTranslation("pages", { keyPrefix: "extracurriculares" });

  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [search, setSearch] = useState("");
  const [classroomFilter, setClassroomFilter] = useState<string>(ALL_CLASSES);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [selectedActivityId, setSelectedActivityId] = useState<string>("");

  const activityOptions = useMemo(() => {
    if (activities.length > 0) return activities;
    return activity ? [activity] : [];
  }, [activities, activity]);

  const selectedActivity = useMemo(() => {
    const id = selectedActivityId || activity?.id || "";
    return activityOptions.find((a) => a.id === id) ?? activity ?? null;
  }, [selectedActivityId, activity, activityOptions]);

  const effectiveHasChargeRule =
    hasChargeRule || (!!selectedActivity && !!activitiesWithRules?.has(selectedActivity.id));

  useEffect(() => {
    if (!open) return;
    setSearch("");
    setClassroomFilter(ALL_CLASSES);
    setSelectedActivityId(activity?.id ?? activities[0]?.id ?? "");
  }, [open, activity?.id, activities]);

  const load = async () => {
    if (!selectedActivity || !schoolId) return;
    setLoading(true);
    let studentsQuery = supabase
      .from("students")
      .select("id, full_name, classroom_id, classroom:classrooms(name)")
      .eq("school_id", schoolId)
      .order("full_name");

    if (restrictStudentIds !== undefined) {
      if (restrictStudentIds.length === 0) {
        setStudents([]);
        setEnrollments([]);
        setLoading(false);
        return;
      }
      studentsQuery = studentsQuery.in("id", restrictStudentIds);
    } else if (isParent) {
      if (!childIds || childIds.length === 0) {
        setStudents([]);
        setEnrollments([]);
        setLoading(false);
        return;
      }
      studentsQuery = studentsQuery.in("id", childIds);
    }

    const [{ data: studs }, { data: enrolls }] = await Promise.all([
      studentsQuery,
      supabase
        .from("extracurricular_enrollments")
        .select("id, student_id, status")
        .eq("activity_id", selectedActivity.id),
    ]);
    setStudents((studs ?? []) as Student[]);
    setEnrollments((enrolls ?? []) as Enrollment[]);
    setLoading(false);
  };

  useEffect(() => {
    if (open && selectedActivity?.id) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedActivity?.id, restrictStudentIds?.join(","), isParent, childIds?.join(",")]);

  const enrolledMap = useMemo(() => {
    const m = new Map<string, Enrollment>();
    enrollments.forEach((e) => m.set(e.student_id, e));
    return m;
  }, [enrollments]);

  const activeCount = enrollments.filter((e) => e.status === "ativa").length;
  const capacity = selectedActivity?.capacity ?? 0;

  const classroomOptions = useMemo(() => {
    const map = new Map<string, string>();
    let hasNoClass = false;
    for (const s of students) {
      if (!s.classroom_id) {
        hasNoClass = true;
        continue;
      }
      const name = s.classroom?.name?.trim() || t("enrollment_dialog.class_unnamed");
      if (!map.has(s.classroom_id)) map.set(s.classroom_id, name);
    }
    const list = [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    return { list, hasNoClass };
  }, [students, t]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (classroomFilter === NO_CLASS) {
        if (s.classroom_id) return false;
      } else if (classroomFilter !== ALL_CLASSES) {
        if (s.classroom_id !== classroomFilter) return false;
      }
      if (q && !s.full_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [students, search, classroomFilter]);

  const toggleEnrollment = async (studentId: string, checked: boolean) => {
    if (!selectedActivity || !schoolId) return;
    setWorking(true);
    if (checked) {
      if (capacity > 0 && activeCount >= capacity) {
        toast.error(t("enrollment_dialog.toast_capacity_full"));
        setWorking(false);
        return;
      }
      const existing = enrolledMap.get(studentId);
      if (existing) {
        const { error } = await supabase.from("extracurricular_enrollments").update({ status: "ativa" }).eq("id", existing.id);
        if (error) toast.error(error.message);
      } else {
        const { error } = await supabase.from("extracurricular_enrollments").insert({
          activity_id: selectedActivity.id,
          student_id: studentId,
          school_id: schoolId,
          status: "ativa",
        });
        if (error) toast.error(error.message);
      }
    } else {
      const existing = enrolledMap.get(studentId);
      if (existing) {
        const { error } = await supabase.from("extracurricular_enrollments").delete().eq("id", existing.id);
        if (error) toast.error(error.message);
      }
    }
    await load();
    setWorking(false);
  };

  const canGenerateCharges = effectiveHasChargeRule;

  const generateAllFees = async () => {
    if (!selectedActivity) return;
    if (!canGenerateCharges) {
      toast.error(t("enrollment_dialog.toast_set_fee_first"));
      return;
    }
    const active = enrollments.filter((e) => e.status === "ativa");
    if (active.length === 0) {
      toast.error(t("enrollment_dialog.toast_no_active"));
      return;
    }
    setWorking(true);
    let total = 0;
    for (const e of active) {
      const { data, error } = await supabase.rpc("generate_activity_fees", { _enrollment_id: e.id });
      if (!error) total += (data as number) ?? 0;
    }
    setWorking(false);
    toast.success(t("enrollment_dialog.toast_fees_generated", { count: total }));
  };

  const generateForOne = async (enrollmentId: string) => {
    if (!canGenerateCharges) {
      toast.error(t("enrollment_dialog.toast_set_fee_first"));
      return;
    }
    setGeneratingId(enrollmentId);
    const { data, error } = await supabase.rpc("generate_activity_fees", { _enrollment_id: enrollmentId });
    setGeneratingId(null);
    if (error) toast.error(error.message);
    else toast.success(t("enrollment_dialog.toast_fees_generated", { count: (data as number) ?? 0 }));
  };

  const showActivityPicker = activityOptions.length > 1 || (!activity && activityOptions.length >= 1);
  const showClassroomFilter = !isParent && (classroomOptions.list.length > 0 || classroomOptions.hasNoClass);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col overflow-hidden gap-4">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            {selectedActivity
              ? t("enrollment_dialog.title", { name: selectedActivity.name })
              : t("enroll_student")}
          </DialogTitle>
        </DialogHeader>

        {showActivityPicker ? (
          <div className="shrink-0 space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">{t("select_activity")}</label>
            <select
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={selectedActivity?.id ?? ""}
              onChange={(e) => setSelectedActivityId(e.target.value)}
            >
              {activityOptions.length === 0 ? (
                <option value="">{t("enroll_disabled_no_activities")}</option>
              ) : (
                activityOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))
              )}
            </select>
          </div>
        ) : null}

        {!selectedActivity ? (
          <div className="p-8 text-center text-sm text-muted-foreground">{t("enroll_disabled_no_activities")}</div>
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-muted-foreground">
                <span className="font-semibold text-foreground">{activeCount}</span>
                {capacity > 0 && <> / {capacity}</>} {t("enrollment_dialog.enrolled_suffix")}
                <span className="mx-2">•</span>
                <span className="text-xs">
                  {effectiveHasChargeRule
                    ? t("enrollment_dialog.rule_active_hint")
                    : t("enrollment_dialog.billing_via_rules_hint")}
                </span>
              </div>
              {canEdit && canGenerateCharges && (
                <Button size="sm" onClick={() => void generateAllFees()} disabled={working}>
                  <Sparkles className="h-4 w-4 mr-1" />
                  {t("enrollment_dialog.generate_charges")}
                </Button>
              )}
            </div>

            <div
              className={cn(
                "shrink-0 grid gap-2",
                showClassroomFilter ? "sm:grid-cols-[minmax(0,14rem)_1fr]" : "grid-cols-1",
              )}
            >
              {showClassroomFilter ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    {t("enrollment_dialog.filter_class")}
                  </label>
                  <Select value={classroomFilter} onValueChange={setClassroomFilter}>
                    <SelectTrigger className="h-10">
                      <SelectValue placeholder={t("enrollment_dialog.filter_class")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_CLASSES}>{t("enrollment_dialog.all_classes")}</SelectItem>
                      {classroomOptions.list.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                      {classroomOptions.hasNoClass ? (
                        <SelectItem value={NO_CLASS}>{t("enrollment_dialog.no_class")}</SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">
                  {t("enrollment_dialog.search_label")}
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={t("enrollment_dialog.search_student")}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-10 pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border border-border">
              {loading ? (
                <div className="p-8 text-center text-sm text-muted-foreground">{t("enrollment_dialog.loading")}</div>
              ) : filteredStudents.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">{t("enrollment_dialog.empty_students")}</div>
              ) : (
                <ul className="divide-y divide-border">
                  {filteredStudents.map((s) => {
                    const enrollment = enrolledMap.get(s.id);
                    const isEnrolled = enrollment?.status === "ativa";
                    return (
                      <li
                        key={s.id}
                        className={cn(
                          "flex items-center justify-between gap-3 px-3 py-2.5 transition-colors",
                          isEnrolled && "bg-accent/40",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{s.full_name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {s.classroom?.name?.trim() || t("enrollment_dialog.no_class")}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {isEnrolled && enrollment && canEdit && canGenerateCharges && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void generateForOne(enrollment.id)}
                              disabled={generatingId === enrollment.id}
                            >
                              <Sparkles className="h-3.5 w-3.5 mr-1" />
                              {generatingId === enrollment.id ? "..." : t("enrollment_dialog.generate_one")}
                            </Button>
                          )}
                          {(canEdit || isParent) && (
                            <Button
                              size="sm"
                              variant={isEnrolled ? "secondary" : "default"}
                              disabled={working}
                              onClick={() => void toggleEnrollment(s.id, !isEnrolled)}
                              className={cn(
                                "min-w-[90px]",
                                isEnrolled && "bg-green-100 text-green-700 hover:bg-green-200",
                              )}
                            >
                              {isEnrolled ? t("enrollment_dialog.enrolled_btn") : t("enrollment_dialog.enroll_btn")}
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {!loading && filteredStudents.length > 0 ? (
              <p className="shrink-0 text-xs text-muted-foreground">
                {t("enrollment_dialog.showing_count", {
                  shown: filteredStudents.length,
                  total: students.length,
                })}
              </p>
            ) : null}
          </>
        )}

        <DialogFooter className="shrink-0 gap-2 sm:gap-2">
          {onViewCharges && (
            <Button variant="secondary" onClick={onViewCharges}>
              {t("enrollment_dialog.view_charges")}
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("enrollment_dialog.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

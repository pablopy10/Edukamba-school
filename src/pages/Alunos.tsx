import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useIsRestoring, useQuery } from "@tanstack/react-query";
import { Search, Plus, Pencil, Trash2, Loader2, Upload, UserCog, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, sortByName } from "@/lib/utils";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { StudentFormDialog, StudentRow } from "@/components/alunos/StudentFormDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { ExcelImportDialog, type ImportField } from "@/components/shared/ExcelImportDialog";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { useAuth } from "@/hooks/useAuth";
import { useParentChildren } from "@/hooks/useParentChildren";
import { useTeacherClassrooms } from "@/hooks/useTeacherClassrooms";
import { PageLoadingSkeleton } from "@/components/dashboard/PageLoadingSkeleton";
import { NativeMobileFabPortal } from "@/components/dashboard/NativeMobileFabPortal";
import { isMobileAppExperience, NATIVE_MOBILE_FAB_BUTTON_CLASSNAME } from "@/lib/nativeApp";
import { Button } from "@/components/ui/button";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import {
  fetchTeacherAlunosQuery,
  teacherAlunosQueryKey,
} from "@/lib/offline/teacherListQueries";
import { queryClient } from "@/lib/queryClient";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { intlLocaleTagFromLng } from "@/lib/intlLocale";
import {
  fetchClassroomRosterByEnrollments as fetchYearClassroomRoster,
} from "@/lib/classroomRoster";

type ClassroomOpt = { id: string; name: string };

const PAGE_SIZE = 10;

const avatarStyles: Record<string, string> = {
  lilac: "bg-pastel-lilac text-pastel-lilac-foreground",
  blue: "bg-pastel-blue text-pastel-blue-foreground",
  yellow: "bg-pastel-yellow text-pastel-yellow-foreground",
  green: "bg-pastel-green text-pastel-green-foreground",
  pink: "bg-pastel-pink text-pastel-pink-foreground",
};

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");

const Alunos = () => {
  const { t, i18n } = useTranslation("pages");
  const { t: tCommon } = useTranslation("common");
  const localeTag = intlLocaleTagFromLng(i18n.language);
  const persistRestoring = useIsRestoring();
  const native = isMobileAppExperience();
  const { user } = useAuth();
  const { selectedYearId } = useAcademicYear();
  const { isParent, childIds, loading: parentLoading } = useParentChildren();
  const { isTeacher, classroomIds: teacherClassroomIds, loading: teacherLoading } = useTeacherClassrooms();
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [classrooms, setClassrooms] = useState<ClassroomOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterClassroom, setFilterClassroom] = useState<string>("all");
  /** Admin: por omissão só alunos com matrícula no ano seleccionado. */
  const [enrollmentScope, setEnrollmentScope] = useState<"year" | "all">("year");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [deleting, setDeleting] = useState<StudentRow | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const { canWrite, canDelete } = useModuleAccess("alunos");
  const teacherNative = native && isTeacher;
  const showBulkChrome = canWrite;

  const excelImportFields = useMemo((): ImportField[] => [
    {
      key: "full_name",
      label: t("alunos.import.fields.full_name"),
      required: true,
      aliases: ["nome", "name", "aluno"],
      example: t("alunos.import.examples.full_name"),
    },
    {
      key: "email",
      label: t("alunos.import.fields.email"),
      aliases: ["e-mail"],
      example: t("alunos.import.examples.email"),
    },
    {
      key: "phone",
      label: t("alunos.import.fields.phone"),
      aliases: ["telemovel", "tel", "phone"],
      example: t("alunos.import.examples.phone"),
    },
    {
      key: "enrollment_number",
      label: t("alunos.import.fields.enrollment_number"),
      aliases: ["matricula", "n matricula", "numero"],
      example: t("alunos.import.examples.enrollment_number"),
    },
    {
      key: "birth_date",
      label: t("alunos.import.fields.birth_date"),
      aliases: ["data nascimento", "nascimento", "birth"],
      example: t("alunos.import.examples.birth_date"),
    },
    {
      key: "gender",
      label: t("alunos.import.fields.gender"),
      aliases: ["genero", "sexo"],
      example: t("alunos.import.examples.gender"),
    },
    {
      key: "classroom",
      label: t("alunos.import.fields.classroom"),
      aliases: ["turma", "classe", "classroom"],
      example: t("alunos.import.examples.classroom"),
    },
  ], [t]);

  const teacherAlunosQuery = useQuery({
    queryKey: teacherAlunosQueryKey(
      user?.id ?? "__pending__",
      selectedYearId ?? "__pending__",
      teacherClassroomIds,
    ),
    queryFn: () =>
      fetchTeacherAlunosQuery({
        academicYearId: selectedYearId!,
        classroomIds: teacherClassroomIds,
      }),
    enabled:
      isTeacher &&
      !!user?.id &&
      !!selectedYearId &&
      !teacherLoading &&
      teacherClassroomIds.length > 0,
    networkMode: "offlineFirst",
  });

  const listStudents = isTeacher ? (teacherAlunosQuery.data?.students ?? []) : students;
  const listClassrooms = isTeacher ? (teacherAlunosQuery.data?.classrooms ?? []) : classrooms;

  useEffect(() => {
    if (isTeacher) {
      setLoading(false);
    }
  }, [isTeacher]);

  /** Professor na app nativa: garantir turma válida no Select (sem item «todas»). */
  const resolvedClassroomFilter = useMemo(() => {
    if (teacherNative && listClassrooms.length > 0 && (filterClassroom === "all" || !listClassrooms.some((c) => c.id === filterClassroom))) {
      return listClassrooms[0].id;
    }
    return filterClassroom;
  }, [teacherNative, listClassrooms, filterClassroom]);

  useEffect(() => {
    if (!teacherNative || listClassrooms.length === 0) return;
    const first = listClassrooms[0].id;
    if (filterClassroom === "all" || !listClassrooms.some((c) => c.id === filterClassroom)) {
      setFilterClassroom(first);
    }
  }, [teacherNative, listClassrooms, filterClassroom]);

  const load = async () => {
    if (isTeacher) return;
    setLoading(true);

    // Obter school_id do perfil — obrigatório para filtrar alunos
    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id;
    if (!userId) { setLoading(false); return; }

    const { data: myProfile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id")
      .eq("id", userId)
      .maybeSingle();
    const schoolId = effectiveSchoolIdFromProfile(myProfile);

    let classroomsQuery = supabase.from("classrooms").select("id, name, academic_year_id").order("name");
    if (selectedYearId) classroomsQuery = classroomsQuery.eq("academic_year_id", selectedYearId);
    if (schoolId) classroomsQuery = classroomsQuery.eq("school_id", schoolId);

    let studentsQuery = supabase
      .from("students")
      .select(
        "id, full_name, email, phone, birth_date, gender, enrollment_number, classroom_id, avatar_color, school_id, user_id, classrooms(id, name, homeroom_teacher:profiles!classrooms_homeroom_teacher_id_fkey(full_name))",
      )
      .order("created_at", { ascending: false });
    // Filtro obrigatório por escola — nunca mostrar alunos de todas as escolas
    if (schoolId) {
      studentsQuery = studentsQuery.eq("school_id", schoolId);
    } else if (!isParent) {
      // Sem escola definida e não é encarregado — não mostrar nada
      setStudents([]);
      setClassrooms([]);
      setLoading(false);
      return;
    }
    if (isParent) {
      if (childIds.length === 0) {
        setStudents([]);
        setClassrooms([]);
        setLoading(false);
        return;
      }
      studentsQuery = studentsQuery.in("id", childIds);
    } else if (enrollmentScope === "year" && selectedYearId) {
      const [{ data: cDataOnly, error: cErr }, roster] = await Promise.all([
        classroomsQuery,
        fetchYearClassroomRoster({
          academicYearId: selectedYearId,
          schoolId: schoolId ?? undefined,
          studentSelect:
            "id, full_name, email, phone, birth_date, gender, enrollment_number, avatar_color, school_id, user_id",
        }),
      ]);
      if (cErr) {
        toast({
          title: t("alunos.toast_load_error"),
          description: cErr.message,
          variant: "destructive",
        });
        setStudents([]);
        setClassrooms([]);
        setLoading(false);
        return;
      }
      const classroomList = sortByName([...(cDataOnly ?? [])] as ClassroomOpt[]);
      const classroomMeta = new Map(classroomList.map((c) => [c.id, c]));
      setStudents(
        roster.map((r) => ({
          ...r,
          classrooms: r.classroom_id
            ? {
                id: r.classroom_id,
                name: classroomMeta.get(r.classroom_id)?.name ?? "",
                homeroom_teacher: null,
              }
            : null,
        })) as unknown as StudentRow[],
      );
      setClassrooms(classroomList);
      setLoading(false);
      return;
    }
    const [{ data: sData, error: sErr }, { data: cData }] = await Promise.all([
      studentsQuery,
      classroomsQuery,
    ]);
    if (sErr) {
      toast({
        title: t("alunos.toast_load_error"),
        description: sErr.message,
        variant: "destructive",
      });
    }
    setStudents((sData ?? []) as unknown as StudentRow[]);
    let classroomList = (cData ?? []) as ClassroomOpt[];
    const sortedClassrooms = sortByName([...classroomList]);
    setClassrooms(sortedClassrooms);

    setLoading(false);
  };

  useEffect(() => {
    if (isTeacher || parentLoading || teacherLoading) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedYearId, parentLoading, isParent, childIds.join(","), teacherLoading, enrollmentScope]);

  const refreshAfterMutation = async () => {
    if (isTeacher && user?.id) {
      await queryClient.invalidateQueries({
        queryKey: ["alunos", user.id],
        exact: false,
      });
      return;
    }
    await load();
  };

  const teacherAwaitingHydration =
    !persistRestoring &&
    isTeacher &&
    !!user?.id &&
    !!selectedYearId &&
    !teacherLoading &&
    teacherClassroomIds.length > 0 &&
    teacherAlunosQuery.data === undefined &&
    teacherAlunosQuery.isPending;

  /** Apenas admin/encarregado: o professor usa cache React Query + skeleton acima. */
  const adminListFetching = !isTeacher && loading;

  const classroomName = (id: string | null) => listClassrooms.find((c) => c.id === id)?.name ?? "—";

  const filtered = useMemo(() => {
    return listStudents.filter((s) => {
      const matchSearch =
        !search ||
        [s.full_name, s.email ?? "", s.enrollment_number ?? "", classroomName(s.classroom_id)].some((f) =>
          f.toLowerCase().includes(search.toLowerCase()),
        );
      const matchClass = resolvedClassroomFilter === "all" || s.classroom_id === resolvedClassroomFilter;
      return matchSearch && matchClass;
    });
  }, [listStudents, search, resolvedClassroomFilter, listClassrooms]);

  useEffect(() => {
    setPage(0);
  }, [search, resolvedClassroomFilter, enrollmentScope]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const paged = useMemo(
    () => filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE),
    [filtered, safePage],
  );
  const pageFrom = filtered.length === 0 ? 0 : safePage * PAGE_SIZE + 1;
  const pageTo = Math.min((safePage + 1) * PAGE_SIZE, filtered.length);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  const allSelected = filtered.length > 0 && selected.length === filtered.length;
  const toggleAll = () => setSelected(allSelected ? [] : filtered.map((s) => s.id));

  const handleDelete = async () => {
    if (!deleting) return;
    const { error } = await supabase.from("students").delete().eq("id", deleting.id);
    if (error) {
      toast({ title: t("alunos.toast_delete_error"), description: error.message, variant: "destructive" });
    } else {
      toast({ title: t("alunos.toast_removed_title") });
      setDeleting(null);
      void refreshAfterMutation();
    }
  };

  const stats = useMemo(() => {
    return {
      total: listStudents.length,
      active: listStudents.length,
      newThisMonth: listStudents.filter(() => false).length,
      inactive: 0,
    };
  }, [listStudents]);

  if (parentLoading || teacherAwaitingHydration) return <PageLoadingSkeleton />;

  const renderStudentCard = (student: StudentRow) => {
    const isSelected = selected.includes(student.id);
    const initials = initialsOf(student.full_name) || "??";
    const color = (student.avatar_color as string) || "blue";
    const birthStr = student.birth_date ? new Date(student.birth_date).toLocaleDateString(localeTag) : "—";
    const genderLabel =
      student.gender === "M"
        ? t("alunos.gender_m")
        : student.gender === "F"
          ? t("alunos.gender_f")
          : student.gender;

    return (
      <div
        key={student.id}
        className={cn(
          "rounded-2xl border border-border bg-background p-4 shadow-soft transition-colors",
          isSelected ? "border-pastel-blue/60 bg-pastel-blue/10" : "hover:bg-muted/30",
        )}
      >
        <div className="flex gap-3">
          {showBulkChrome && (
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => toggle(student.id)}
              className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-pastel-blue-foreground"
              aria-label={t("alunos.aria_select", { name: student.full_name })}
            />
          )}
          <div
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold",
              avatarStyles[color] ?? avatarStyles.blue,
            )}
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <Link
              to={`/alunos/${student.id}`}
              className="font-semibold text-foreground transition-colors hover:text-pastel-blue-foreground hover:underline"
            >
              {student.full_name}
            </Link>
            <p className="mt-0.5 text-sm text-muted-foreground">{student.email ?? "—"}</p>
            {student.phone ? <p className="text-xs text-muted-foreground">{student.phone}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                {t("alunos.tag_class")} {classroomName(student.classroom_id)}
              </span>
              {student.classrooms?.homeroom_teacher?.full_name ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-pastel-green/25 px-2.5 py-1 text-xs font-medium text-pastel-green-foreground">
                  <UserCog className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  {t("alunos.tag_homeroom")} {student.classrooms.homeroom_teacher.full_name}
                </span>
              ) : null}
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                {t("alunos.tag_enrollment_no")} {student.enrollment_number ?? "—"}
              </span>
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                {t("alunos.tag_birth")} {birthStr}
              </span>
              {genderLabel ? (
                <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">{genderLabel}</span>
              ) : null}
            </div>
          </div>
          {canWrite || canDelete ? (
            <div className="flex shrink-0 flex-col gap-1">
              {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setEditing(student);
                  setFormOpen(true);
                }}
                title={t("shared.edit")}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-yellow/50 hover:text-pastel-yellow-foreground"
              >
                <Pencil className="h-4 w-4" strokeWidth={1.75} />
              </button>
              )}
              {canDelete && (
              <button
                type="button"
                onClick={() => setDeleting(student)}
                title={t("shared.delete")}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-pink/50 hover:text-pastel-pink-foreground"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
              )}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <>
      <div className={cn("flex flex-col gap-6", native && canWrite && "relative pb-28")}>
        {/* Page header */}
        <div className={cn("flex flex-col gap-4", native ? "" : "sm:flex-row sm:items-center sm:justify-between")}>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{tCommon("nav.students")}</h1>
            <p className="text-sm text-muted-foreground">
              {isParent
                ? t("alunos.header_sub_parent")
                : isTeacher
                  ? t("alunos.header_sub_teacher")
                  : t("alunos.header_sub_admin")}
            </p>
          </div>
          <div className={cn("flex flex-wrap items-center gap-3", native && "w-full")}>
            <div className={cn("relative", native ? "min-w-0 flex-1" : "")}>
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                type="text"
                placeholder={t("alunos.search_placeholder")}
                className={cn(
                  "h-11 rounded-full border border-border bg-card pl-11 pr-4 text-sm shadow-soft outline-none transition-[var(--transition-smooth)] focus:border-primary focus:ring-2 focus:ring-primary/20",
                  native ? "w-full min-w-0" : "w-72",
                )}
              />
            </div>
            {canWrite && (
              <>
                {!native && (
                <>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                  className="flex h-11 items-center gap-2 rounded-full bg-pastel-blue px-5 text-sm font-semibold text-pastel-blue-foreground shadow-soft transition-[var(--transition-smooth)] hover:opacity-90"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.25} />
                  {t("alunos.new_student")}
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="flex h-11 items-center gap-2 rounded-full bg-pastel-green px-5 text-sm font-semibold text-pastel-green-foreground shadow-soft transition-[var(--transition-smooth)] hover:opacity-90"
                >
                  <Upload className="h-4 w-4" strokeWidth={2.25} />
                  {t("alunos.import_excel")}
                </button>
                </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Filters row */}
        {!isParent && (
          <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-card p-4 shadow-card">
            {!isTeacher && (
              <div className={cn("min-w-[200px]", native && "min-w-0 w-full")}>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {t("alunos.filter_year_scope")}
                </label>
                <Select
                  value={enrollmentScope}
                  onValueChange={(v) => setEnrollmentScope(v as "year" | "all")}
                >
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="year">{t("alunos.scope_enrolled_year")}</SelectItem>
                    <SelectItem value="all">{t("alunos.scope_all_students")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className={cn("min-w-[200px] flex-1", native && "min-w-0 w-full")}>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">{t("alunos.filter_class")}</label>
              {teacherNative && listClassrooms.length === 0 ? (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  {t("alunos.teacher_no_classes")}
                </p>
              ) : (
              <Select
                value={resolvedClassroomFilter}
                onValueChange={setFilterClassroom}
                disabled={false}
              >
                <SelectTrigger className="h-10">
                  <SelectValue placeholder={teacherNative ? t("alunos.select_no_classes") : undefined} />
                </SelectTrigger>
                <SelectContent>
                  {!teacherNative && <SelectItem value="all">{t("alunos.all_classes")}</SelectItem>}
                  {listClassrooms.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              )}
            </div>
            {(filterClassroom !== "all" || enrollmentScope !== "year") && !teacherNative && (
              <button
                type="button"
                onClick={() => {
                  setFilterClassroom("all");
                  setEnrollmentScope("year");
                }}
                className="h-10 rounded-md border border-border bg-background px-3 text-xs font-medium text-muted-foreground hover:bg-muted"
              >
                {t("alunos.clear_filters")}
              </button>
            )}
          </div>
        )}

        {/* Stats row — omitido na app nativa */}
        {!isParent && !native && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: t("alunos.kpi_total"), value: String(stats.total), color: "bg-pastel-blue text-pastel-blue-foreground" },
              { label: t("alunos.kpi_active"), value: String(stats.active), color: "bg-pastel-green text-pastel-green-foreground" },
              { label: t("alunos.kpi_new_month"), value: String(stats.newThisMonth), color: "bg-pastel-yellow text-pastel-yellow-foreground" },
              { label: t("alunos.kpi_inactive"), value: String(stats.inactive), color: "bg-pastel-pink text-pastel-pink-foreground" },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl bg-card p-5 shadow-card">
                <span className={cn("inline-block rounded-full px-3 py-1 text-xs font-medium", stat.color)}>
                  {stat.label}
                </span>
                <p className="mt-3 text-3xl font-bold text-foreground">{stat.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Lista: cartões na app nativa; tabela na web */}
        <div className="rounded-2xl bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
            <h2 className="text-lg font-bold text-foreground">{t("alunos.list_title")}</h2>
            {selected.length > 0 && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">{t("alunos.selected_count", { count: selected.length })}</span>
              </div>
            )}
          </div>

          {native ? (
            <div className="flex flex-col gap-3 p-4">
              {showBulkChrome && filtered.length > 0 && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    className="h-4 w-4 cursor-pointer rounded border-border accent-pastel-blue-foreground"
                  />
                  {t("alunos.select_all", { count: filtered.length })}
                </label>
              )}
              {adminListFetching && (
                <div className="flex justify-center py-12 text-muted-foreground">
                  <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
                </div>
              )}
              {!adminListFetching && filtered.length === 0 && (
                <p className="py-10 text-center text-sm text-muted-foreground">{t("alunos.empty_list")}</p>
              )}
              {!adminListFetching && paged.map(renderStudentCard)}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-pastel-blue/40 text-left text-xs uppercase tracking-wider text-pastel-blue-foreground">
                    <th className="w-12 py-4 pl-5">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        className="h-4 w-4 cursor-pointer rounded border-border accent-pastel-blue-foreground"
                      />
                    </th>
                    <th className="py-4 pr-4 font-semibold">{t("alunos.col_student_name")}</th>
                    <th className="py-4 pr-4 font-semibold">{t("alunos.col_enrollment_no")}</th>
                    <th className="py-4 pr-4 font-semibold">{t("alunos.col_class")}</th>
                    <th className="py-4 pr-4 font-semibold">{t("alunos.col_homeroom")}</th>
                    <th className="py-4 pr-4 font-semibold">{t("alunos.col_birth_date")}</th>
                    {!isParent && (
                      <th className="py-4 pr-5 text-right font-semibold">{t("shared.actions")}</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {adminListFetching && (
                    <tr>
                      <td colSpan={isParent ? 6 : 7} className="py-10 text-center text-muted-foreground">
                        <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                      </td>
                    </tr>
                  )}
                  {!adminListFetching && filtered.length === 0 && (
                    <tr>
                      <td colSpan={isParent ? 6 : 7} className="py-10 text-center text-muted-foreground">
                        {t("alunos.empty_list")}
                      </td>
                    </tr>
                  )}
                  {!adminListFetching &&
                    paged.map((row) => {
                      const isSelected = selected.includes(row.id);
                      const initials = initialsOf(row.full_name) || "??";
                      const color = (row.avatar_color as string) || "blue";
                      return (
                        <tr
                          key={row.id}
                          className={cn(
                            "border-b border-border last:border-0 transition-colors",
                            isSelected ? "bg-pastel-blue/15" : "hover:bg-muted/40",
                          )}
                        >
                          <td className="py-4 pl-5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggle(row.id)}
                              className="h-4 w-4 cursor-pointer rounded border-border accent-pastel-blue-foreground"
                            />
                          </td>
                          <td className="py-4 pr-4">
                            <div className="flex items-center gap-3">
                              <div
                                className={cn(
                                  "flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold",
                                  avatarStyles[color] ?? avatarStyles.blue,
                                )}
                              >
                                {initials}
                              </div>
                              <div>
                                <Link
                                  to={`/alunos/${row.id}`}
                                  className="font-semibold text-foreground transition-colors hover:text-pastel-blue-foreground hover:underline"
                                >
                                  {row.full_name}
                                </Link>
                                <p className="text-xs text-muted-foreground">{row.email ?? ""}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-4 pr-4 text-foreground">{row.enrollment_number ?? "—"}</td>
                          <td className="py-4 pr-4">
                            <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground">
                              {classroomName(row.classroom_id)}
                            </span>
                          </td>
                          <td className="py-4 pr-4 text-foreground">
                            {row.classrooms?.homeroom_teacher?.full_name ? (
                              <span className="inline-flex items-center gap-1 text-sm">
                                <UserCog className="h-3.5 w-3.5 shrink-0 text-pastel-green-foreground" strokeWidth={1.75} />
                                {row.classrooms.homeroom_teacher.full_name}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="py-4 pr-4 text-muted-foreground">
                            {row.birth_date ? new Date(row.birth_date).toLocaleDateString(localeTag) : "—"}
                          </td>
                          {!isParent && (
                            <td className="py-4 pr-5">
                              <div className="flex items-center justify-end gap-1">
                                {(canWrite || canDelete) && (
                                  <>
                                    {canWrite && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditing(row);
                                        setFormOpen(true);
                                      }}
                                      title={t("shared.edit")}
                                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-yellow/50 hover:text-pastel-yellow-foreground"
                                    >
                                      <Pencil className="h-4 w-4" strokeWidth={1.75} />
                                    </button>
                                    )}
                                    {canDelete && (
                                    <button
                                      type="button"
                                      onClick={() => setDeleting(row)}
                                      title={t("shared.delete")}
                                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-pastel-pink/50 hover:text-pastel-pink-foreground"
                                    >
                                      <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                                    </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          <div className="flex flex-col items-center justify-between gap-3 border-t border-border p-5 sm:flex-row">
            <p className="text-xs text-muted-foreground">
              {t("alunos.pagination_showing", { from: pageFrom, to: pageTo, total: filtered.length })}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage(Math.max(0, safePage - 1))}
                disabled={safePage === 0 || adminListFetching}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-40"
                aria-label={t("alunos.page_prev")}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-xs text-muted-foreground">
                {t("alunos.page_indicator", { current: safePage + 1, total: totalPages })}
              </span>
              <button
                type="button"
                onClick={() => setPage(safePage + 1 < totalPages ? safePage + 1 : safePage)}
                disabled={safePage + 1 >= totalPages || adminListFetching}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card disabled:opacity-40"
                aria-label={t("alunos.page_next")}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {native && canWrite && (
        <NativeMobileFabPortal>
          <Button
            type="button"
            size="icon"
            className={NATIVE_MOBILE_FAB_BUTTON_CLASSNAME}
            aria-label={t("alunos.fab_new_aria")}
            onClick={() => { setEditing(null); setFormOpen(true); }}
          >
            <Plus className="h-6 w-6" />
          </Button>
        </NativeMobileFabPortal>
      )}

      <StudentFormDialog open={formOpen} onOpenChange={setFormOpen} classrooms={listClassrooms} student={editing} onSaved={refreshAfterMutation} />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("alunos.delete_dialog_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("alunos.delete_intro")}{" "}
              <strong>{deleting?.full_name}</strong>
              {t("alunos.delete_suffix")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("shared.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("alunos.delete_confirm_action")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {!native && (
      <ExcelImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title={t("alunos.import.title")}
        description={t("alunos.import.description")}
        templateSheetName={t("alunos.import.sheet_name")}
        fields={excelImportFields}
        onImportRow={async (row) => {
          if (!row.full_name) throw new Error(t("alunos.import.missing_name_error"));
          const { data: profile } = await supabase
            .from("profiles")
            .select("school_id, support_context_school_id")
            .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
            .maybeSingle();
          const schoolId = effectiveSchoolIdFromProfile(profile);
          if (!schoolId) throw new Error(t("alunos.import.school_not_found_error"));
          let classroom_id: string | null = null;
          if (row.classroom) {
            const match = listClassrooms.find((c) => c.name.toLowerCase() === row.classroom.toLowerCase());
            classroom_id = match?.id ?? null;
          }
          let gender: string | null = null;
          if (row.gender) {
            const g = row.gender.toLowerCase();
            gender = g.startsWith("m") ? "M" : g.startsWith("f") ? "F" : null;
          }
          let birth_date: string | null = null;
          if (row.birth_date) {
            const d = new Date(row.birth_date);
            if (!isNaN(d.getTime())) birth_date = d.toISOString().slice(0, 10);
          }
          const { error } = await supabase.from("students").insert({
            full_name: row.full_name,
            email: row.email || null,
            phone: row.phone || null,
            enrollment_number: row.enrollment_number || null,
            birth_date,
            gender,
            classroom_id,
            avatar_color: "blue",
            school_id: schoolId,
          });
          if (error) throw new Error(error.message);
        }}
        onCompleted={load}
      />
      )}
    </>
  );
};

export default Alunos;

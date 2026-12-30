import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { dateLocaleTag } from "@/lib/i18nDateLocale";
import {
  Search,
  Clock,
  MapPin,
  LogIn,
  LogOut,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Download,
  CalendarDays,
  Navigation,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { fetchMySchoolId } from "@/lib/effectiveTenant";
import { TENANT_CHANGED_EVENT } from "@/lib/tenantBroadcast";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";

type EntryStatus = "completo" | "em_curso" | "incompleto";

type TimeEntry = {
  id: string;
  profile_id: string | null;
  employee_name: string;
  role: string | null;
  date: string;
  check_in: string | null;
  check_out: string | null;
  hours_worked: number;
  status: EntryStatus;
  check_in_lat: number | null;
  check_in_lng: number | null;
  check_in_address: string | null;
  check_out_lat: number | null;
  check_out_lng: number | null;
  check_out_address: string | null;
};

type Employee = { id: string; name: string; role: string };

const formatTime = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const Timesheet = () => {
  const { t, i18n } = useTranslation("pages", { keyPrefix: "timesheet" });
  const { user } = useAuth();

  const translateRole = useCallback(
    (role: string | null | undefined) => {
      if (!role) return "";
      return t(`roles.${role}`, { defaultValue: role });
    },
    [t],
  );

  const statusMeta = useMemo(
    (): Record<EntryStatus, { label: string; color: string; icon: typeof CheckCircle2 }> => ({
      completo: { label: t("status.completo"), color: "bg-pastel-green text-pastel-green-foreground", icon: CheckCircle2 },
      em_curso: { label: t("status.em_curso"), color: "bg-pastel-blue text-pastel-blue-foreground", icon: Loader2 },
      incompleto: { label: t("status.incompleto"), color: "bg-pastel-yellow text-pastel-yellow-foreground", icon: AlertCircle },
    }),
    [t],
  );

  const monthOptions = useMemo(
    () => Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: t(`months.${i + 1}`) })),
    [t],
  );
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [myProfileId, setMyProfileId] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<string | null>(null);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<EntryStatus | "todos">("todos");
  const [monthFilter, setMonthFilter] = useState<string>(String(new Date().getMonth() + 1)); // "1".."12" or ""
  const [yearFilter, setYearFilter] = useState<string>(String(new Date().getFullYear())); // "yyyy" or ""
  const [selectedEntry, setSelectedEntry] = useState<TimeEntry | null>(null);
  const [registering, setRegistering] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [registerType, setRegisterType] = useState<"in" | "out">("in");
  const [gpsStatus, setGpsStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user) return;
    const loadTenant = () => {
      supabase
        .from("profiles")
        .select("id, school_id, role")
        .eq("id", user.id)
        .maybeSingle()
        .then(async ({ data }) => {
          if (data) {
            const campusId = (await fetchMySchoolId()) ?? data.school_id;
            setSchoolId(campusId);
            setMyProfileId(data.id);
            setMyRole((data as any).role ?? null);
          }
        });
    };
    loadTenant();
    window.addEventListener(TENANT_CHANGED_EVENT, loadTenant);
    return () => window.removeEventListener(TENANT_CHANGED_EVENT, loadTenant);
  }, [user]);

  const isAdmin = myRole === "ADMIN" || myRole === "SUPER_ADMIN" || myRole === "DIRECTOR";

  const loadAll = async () => {
    if (!schoolId) return;
    setLoading(true);
    const [entriesRes, profilesRes] = await Promise.all([
      supabase
        .from("time_entries")
        .select("*")
        .eq("school_id", schoolId)
        .order("date", { ascending: false })
        .order("check_in", { ascending: false }),
      supabase
        .from("profiles")
        .select("id, full_name, role")
        .eq("school_id", schoolId)
        .order("full_name"),
    ]);

    if (entriesRes.error) {
      toast({ title: t("toast_load_error"), description: entriesRes.error.message, variant: "destructive" });
    } else {
      setEntries((entriesRes.data ?? []) as TimeEntry[]);
    }

    if (!profilesRes.error && profilesRes.data) {
      const list: Employee[] = profilesRes.data.map((p: any) => ({
        id: p.id,
        name: p.full_name,
        role: p.role ?? "",
      }));
      setEmployees(list);
      if (!selectedEmployeeId && myProfileId) setSelectedEmployeeId(myProfileId);
      else if (!selectedEmployeeId && list[0]) setSelectedEmployeeId(list[0].id);
    }

    setLoading(false);
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      const matchSearch =
        !search ||
        e.employee_name.toLowerCase().includes(search.toLowerCase()) ||
        (e.role ?? "").toLowerCase().includes(search.toLowerCase()) ||
        translateRole(e.role).toLowerCase().includes(search.toLowerCase());
      const matchStatus = statusFilter === "todos" || e.status === statusFilter;
      let matchMonth = true;
      let matchYear = true;
      if (e.date) {
        const [y, m] = e.date.split("-");
        if (yearFilter) matchYear = y === yearFilter;
        if (monthFilter) matchMonth = parseInt(m, 10) === parseInt(monthFilter, 10);
      } else {
        if (yearFilter || monthFilter) {
          matchMonth = false;
        }
      }
      return matchSearch && matchStatus && matchMonth && matchYear;
    });
  }, [entries, search, statusFilter, monthFilter, yearFilter, translateRole]);

  const resetKey = [search, statusFilter, monthFilter, yearFilter].join("|");
  const { paged, pageFrom, pageTo, page, totalPages, goPrev, goNext, canPrev, canNext } =
    useClientPagination(filtered, resetKey);

  const stats = useMemo(() => {
    const totalHours = entries.reduce((s, e) => s + Number(e.hours_worked || 0), 0);
    const today = new Date().toISOString().split("T")[0];
    const todayEntries = entries.filter((e) => e.date === today);
    const inProgress = entries.filter((e) => e.status === "em_curso").length;
    const completed = entries.filter((e) => e.status === "completo").length;
    return { totalHours, todayCount: todayEntries.length, inProgress, completed };
  }, [entries]);

  const captureGps = () => {
    setGpsStatus("loading");
    if (!navigator.geolocation) {
      setTimeout(() => {
        setCurrentCoords({ lat: -8.839, lng: 13.2894 });
        setGpsStatus("success");
      }, 600);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCurrentCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsStatus("success");
      },
      () => {
        setCurrentCoords({ lat: -8.839, lng: 13.2894 });
        setGpsStatus("success");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const submitRegister = async () => {
    if (!currentCoords || !schoolId || !selectedEmployeeId) return;
    const employee = employees.find((e) => e.id === selectedEmployeeId);
    if (!employee) return;

    setSubmitting(true);
    const nowIso = new Date().toISOString();
    const date = nowIso.split("T")[0];
    const address = t("gps_address");

    if (registerType === "in") {
      // Verificar se já existe um em_curso ativo deste funcionário
      const { data: existing } = await supabase
        .from("time_entries")
        .select("id")
        .eq("school_id", schoolId)
        .eq("profile_id", selectedEmployeeId)
        .eq("status", "em_curso")
        .maybeSingle();

      if (existing) {
        toast({
          title: t("toast_check_in_exists"),
          description: t("toast_check_in_exists_desc"),
          variant: "destructive",
        });
        setSubmitting(false);
        return;
      }

      const { error } = await supabase.from("time_entries").insert({
        school_id: schoolId,
        profile_id: selectedEmployeeId,
        employee_name: employee.name,
        role: employee.role,
        date,
        check_in: nowIso,
        status: "em_curso",
        hours_worked: 0,
        check_in_lat: currentCoords.lat,
        check_in_lng: currentCoords.lng,
        check_in_address: address,
      });
      if (error) {
        toast({ title: t("toast_check_in_error"), description: error.message, variant: "destructive" });
      } else {
        toast({ title: t("toast_check_in_success"), description: employee.name });
      }
    } else {
      // Procurar entrada em_curso
      const { data: open } = await supabase
        .from("time_entries")
        .select("*")
        .eq("school_id", schoolId)
        .eq("profile_id", selectedEmployeeId)
        .eq("status", "em_curso")
        .order("check_in", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!open) {
        toast({
          title: t("toast_no_open_entry"),
          description: t("toast_no_open_entry_desc"),
          variant: "destructive",
        });
        setSubmitting(false);
        return;
      }

      const checkInDate = new Date(open.check_in as string);
      const diffMs = new Date(nowIso).getTime() - checkInDate.getTime();
      const hours = Math.max(0, diffMs / (1000 * 60 * 60));
      const status: EntryStatus = hours >= 6 ? "completo" : "incompleto";

      const { error } = await supabase
        .from("time_entries")
        .update({
          check_out: nowIso,
          check_out_lat: currentCoords.lat,
          check_out_lng: currentCoords.lng,
          check_out_address: address,
          hours_worked: Math.round(hours * 100) / 100,
          status,
        })
        .eq("id", open.id);

      if (error) {
        toast({ title: t("toast_check_out_error"), description: error.message, variant: "destructive" });
      } else {
        toast({
          title: t("toast_check_out_success"),
          description: t("toast_check_out_success_desc", { name: employee.name, hours: hours.toFixed(2) }),
        });
      }
    }

    setSubmitting(false);
    setRegistering(false);
    setGpsStatus("idle");
    setCurrentCoords(null);
    loadAll();
  };

  const exportCsv = () => {
    const header = isAdmin ? t("csv_header_admin") : t("csv_header");
    const rows = filtered
      .map((e) => {
        const base = [
          e.employee_name,
          translateRole(e.role),
          e.date,
          formatTime(e.check_in) ?? "",
          formatTime(e.check_out) ?? "",
          e.hours_worked,
          statusMeta[e.status]?.label ?? e.status,
        ];
        if (isAdmin) {
          base.push(
            e.check_in_lat ?? "",
            e.check_in_lng ?? "",
            e.check_out_lat ?? "",
            e.check_out_lng ?? "",
          );
        }
        return base.join(";");
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `timesheet_${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="flex flex-col gap-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
            <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={exportCsv}
              className="inline-flex items-center gap-2 rounded-xl bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground hover:opacity-90 transition-[var(--transition-smooth)]"
            >
              <Download className="h-4 w-4" />
              {t("export_csv")}
            </button>
            <button
              onClick={() => {
                setRegistering(true);
                setRegisterType("in");
                captureGps();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-soft hover:opacity-90 transition-[var(--transition-smooth)]"
            >
              <LogIn className="h-4 w-4" />
              {t("register_check_in")}
            </button>
            <button
              onClick={() => {
                setRegistering(true);
                setRegisterType("out");
                captureGps();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-pastel-pink px-4 py-2.5 text-sm font-semibold text-pastel-pink-foreground shadow-soft hover:opacity-90 transition-[var(--transition-smooth)]"
            >
              <LogOut className="h-4 w-4" />
              {t("register_check_out")}
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatBox icon={CalendarDays} label={t("kpi_today")} value={stats.todayCount.toString()} tone="bg-pastel-blue text-pastel-blue-foreground" />
          <StatBox icon={Loader2} label={t("kpi_in_progress")} value={stats.inProgress.toString()} tone="bg-pastel-yellow text-pastel-yellow-foreground" />
          <StatBox icon={CheckCircle2} label={t("kpi_completed")} value={stats.completed.toString()} tone="bg-pastel-green text-pastel-green-foreground" />
          <StatBox icon={Clock} label={t("kpi_total_hours")} value={stats.totalHours.toFixed(1) + t("hours_unit")} tone="bg-pastel-lilac text-pastel-lilac-foreground" />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("search_placeholder")}
              className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="h-10 rounded-xl border border-border bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">{t("filter_all_months")}</option>
            {monthOptions.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="h-10 rounded-xl border border-border bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">{t("filter_all_years")}</option>
            {(() => {
              const current = new Date().getFullYear();
              const years = new Set<number>();
              for (let y = current - 4; y <= current + 1; y++) years.add(y);
              entries.forEach((e) => {
                if (e.date) years.add(parseInt(e.date.split("-")[0], 10));
              });
              return Array.from(years)
                .filter((y) => !Number.isNaN(y))
                .sort((a, b) => b - a)
                .map((y) => (
                  <option key={y} value={String(y)}>{y}</option>
                ));
            })()}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as EntryStatus | "todos")}
            className="h-10 rounded-xl border border-border bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="todos">{t("filter_all_statuses")}</option>
            <option value="completo">{t("status.completo")}</option>
            <option value="em_curso">{t("status.em_curso")}</option>
            <option value="incompleto">{t("status.incompleto")}</option>
          </select>
          {(monthFilter || yearFilter || statusFilter !== "todos" || search) && (
            <button
              onClick={() => {
                setMonthFilter("");
                setYearFilter("");
                setStatusFilter("todos");
                setSearch("");
              }}
              className="h-10 rounded-xl bg-secondary px-3 text-xs font-semibold text-foreground hover:opacity-90"
            >
              {t("filter_clear")}
            </button>
          )}
        </div>

        {/* Table */}
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">{t("table_employee")}</th>
                  <th className="px-4 py-3 text-left font-semibold">{t("table_date")}</th>
                  <th className="px-4 py-3 text-left font-semibold">{t("table_check_in")}</th>
                  <th className="px-4 py-3 text-left font-semibold">{t("table_check_out")}</th>
                  <th className="px-4 py-3 text-left font-semibold">{t("table_hours")}</th>
                  {isAdmin && (
                    <th className="px-4 py-3 text-left font-semibold">{t("table_location")}</th>
                  )}
                  <th className="px-4 py-3 text-left font-semibold">{t("table_status")}</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td colSpan={isAdmin ? 7 : 6} className="px-4 py-10 text-center text-sm text-muted-foreground">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                    </td>
                  </tr>
                )}
                {!loading && paged.map((e) => {
                  const meta = statusMeta[e.status] ?? statusMeta.em_curso;
                  const Icon = meta.icon;
                  const checkIn = formatTime(e.check_in);
                  const checkOut = formatTime(e.check_out);
                  return (
                    <tr
                      key={e.id}
                      onClick={() => setSelectedEntry(e)}
                      className="cursor-pointer border-t border-border hover:bg-muted/40 transition-[var(--transition-smooth)]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-pastel-lilac text-pastel-lilac-foreground text-xs font-bold">
                            {e.employee_name
                              .split(" ")
                              .map((n) => n[0])
                              .slice(0, 2)
                              .join("")}
                          </div>
                          <div>
                            <p className="font-semibold text-foreground">{e.employee_name}</p>
                            <p className="text-xs text-muted-foreground">{translateRole(e.role)}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-foreground">{e.date}</td>
                      <td className="px-4 py-3">
                        {checkIn ? (
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <LogIn className="h-3.5 w-3.5 text-pastel-green-foreground" />
                            {checkIn}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">{t("em_dash")}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {checkOut ? (
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <LogOut className="h-3.5 w-3.5 text-pastel-pink-foreground" />
                            {checkOut}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">{t("em_dash")}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-foreground">
                        {Number(e.hours_worked) > 0 ? `${Number(e.hours_worked).toFixed(2)}${t("hours_unit")}` : t("em_dash")}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3">
                          {e.check_in_lat != null && e.check_in_lng != null ? (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <MapPin className="h-3.5 w-3.5" />
                              {Number(e.check_in_lat).toFixed(4)}, {Number(e.check_in_lng).toFixed(4)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">{t("em_dash")}</span>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold", meta.color)}>
                          <Icon className={cn("h-3 w-3", e.status === "em_curso" && "animate-spin")} />
                          {meta.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {!loading && filtered.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 7 : 6} className="px-4 py-10 text-center text-sm text-muted-foreground">
                      {t("empty")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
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
            disabled={loading}
          />
        </div>
      </div>

      {/* Register modal */}
      {registering && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"
          onClick={() => {
            if (submitting) return;
            setRegistering(false);
            setGpsStatus("idle");
            setCurrentCoords(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-card p-6 shadow-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 pb-4">
              <div
                className={cn(
                  "inline-flex h-11 w-11 items-center justify-center rounded-xl",
                  registerType === "in" ? "bg-pastel-green text-pastel-green-foreground" : "bg-pastel-pink text-pastel-pink-foreground",
                )}
              >
                {registerType === "in" ? <LogIn className="h-5 w-5" /> : <LogOut className="h-5 w-5" />}
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  {registerType === "in" ? t("modal_register_in") : t("modal_register_out")}
                </h2>
                <p className="text-xs text-muted-foreground">{t("modal_gps_note")}</p>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("modal_employee")}
                </label>
                <select
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                >
                  {employees.length === 0 && <option value="">{t("modal_no_employees")}</option>}
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}{e.role ? ` — ${translateRole(e.role)}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="flex items-center gap-2 pb-2">
                  <Navigation className="h-4 w-4 text-primary" />
                  <p className="text-sm font-semibold text-foreground">{t("modal_gps_title")}</p>
                </div>
                {gpsStatus === "loading" && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("modal_gps_capturing")}
                  </div>
                )}
                {gpsStatus === "success" && currentCoords && (
                  <div className="flex flex-col gap-1 text-xs">
                    <div className="flex items-center gap-2 text-pastel-green-foreground">
                      <CheckCircle2 className="h-4 w-4" />
                      <span className="font-semibold">{t("modal_gps_captured")}</span>
                    </div>
                    <p className="font-mono text-muted-foreground">
                      {t("modal_lat")} {currentCoords.lat.toFixed(6)}
                    </p>
                    <p className="font-mono text-muted-foreground">
                      {t("modal_lng")} {currentCoords.lng.toFixed(6)}
                    </p>
                  </div>
                )}
                {gpsStatus === "error" && (
                  <p className="text-xs text-destructive">{t("modal_gps_error")}</p>
                )}
                {(gpsStatus === "idle" || gpsStatus === "error") && (
                  <button
                    onClick={captureGps}
                    className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                  >
                    <Navigation className="h-3.5 w-3.5" /> {t("modal_gps_capture_btn")}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 rounded-xl bg-accent px-3 py-2 text-sm">
                <Clock className="h-4 w-4 text-accent-foreground" />
                <span className="text-accent-foreground">
                  {new Date().toLocaleString(dateLocaleTag(i18n.language), {
                    weekday: "long",
                    day: "2-digit",
                    month: "long",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setRegistering(false);
                    setGpsStatus("idle");
                    setCurrentCoords(null);
                  }}
                  disabled={submitting}
                  className="flex-1 rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {t("modal_cancel")}
                </button>
                <button
                  onClick={submitRegister}
                  disabled={!currentCoords || submitting || !selectedEmployeeId}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {t("modal_confirm")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Detail modal */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"
          onClick={() => setSelectedEntry(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-card p-6 shadow-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 pb-4">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-pastel-lilac text-pastel-lilac-foreground text-sm font-bold">
                {selectedEntry.employee_name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </div>
              <div className="flex-1">
                <h2 className="text-lg font-bold text-foreground">{selectedEntry.employee_name}</h2>
                <p className="text-xs text-muted-foreground">
                  {translateRole(selectedEntry.role)} · {selectedEntry.date}
                </p>
              </div>
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold", statusMeta[selectedEntry.status]?.color)}>
                {statusMeta[selectedEntry.status]?.label}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 pb-4">
              <div className="rounded-xl bg-pastel-green/30 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-pastel-green-foreground">{t("detail_check_in")}</p>
                <p className="mt-1 text-lg font-bold text-foreground">{formatTime(selectedEntry.check_in) ?? t("em_dash")}</p>
              </div>
              <div className="rounded-xl bg-pastel-pink/30 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-pastel-pink-foreground">{t("detail_check_out")}</p>
                <p className="mt-1 text-lg font-bold text-foreground">{formatTime(selectedEntry.check_out) ?? t("em_dash")}</p>
              </div>
              <div className="col-span-2 rounded-xl bg-pastel-blue/30 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-pastel-blue-foreground">{t("detail_hours_worked")}</p>
                <p className="mt-1 text-2xl font-bold text-foreground">
                  {Number(selectedEntry.hours_worked) > 0
                    ? `${Number(selectedEntry.hours_worked).toFixed(2)}${t("hours_with_space")}`
                    : t("detail_in_progress")}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              {isAdmin && selectedEntry.check_in_lat != null && selectedEntry.check_in_lng != null && (
                <LocationCard
                  title={t("detail_check_in_location")}
                  lat={Number(selectedEntry.check_in_lat)}
                  lng={Number(selectedEntry.check_in_lng)}
                  address={selectedEntry.check_in_address ?? ""}
                  tone="green"
                />
              )}
              {isAdmin && selectedEntry.check_out_lat != null && selectedEntry.check_out_lng != null && (
                <LocationCard
                  title={t("detail_check_out_location")}
                  lat={Number(selectedEntry.check_out_lat)}
                  lng={Number(selectedEntry.check_out_lng)}
                  address={selectedEntry.check_out_address ?? ""}
                  tone="pink"
                />
              )}
            </div>

            <button
              onClick={() => setSelectedEntry(null)}
              className="mt-5 w-full rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground hover:opacity-90"
            >
              {t("detail_close")}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

const StatBox = ({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Clock;
  label: string;
  value: string;
  tone: string;
}) => (
  <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
    <div className="flex items-center justify-between">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className={cn("inline-flex h-8 w-8 items-center justify-center rounded-lg", tone)}>
        <Icon className="h-4 w-4" />
      </div>
    </div>
    <p className="mt-2 text-2xl font-bold text-foreground">{value}</p>
  </div>
);

const LocationCard = ({
  title,
  lat,
  lng,
  address,
  tone,
}: {
  title: string;
  lat: number;
  lng: number;
  address: string;
  tone: "green" | "pink";
}) => {
  const { t } = useTranslation("pages", { keyPrefix: "timesheet" });
  const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
  return (
    <div className="rounded-xl border border-border bg-muted/40 p-3">
      <div className="flex items-center gap-2 pb-1.5">
        <MapPin className={cn("h-4 w-4", tone === "green" ? "text-pastel-green-foreground" : "text-pastel-pink-foreground")} />
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>
      </div>
      {address && <p className="text-sm font-medium text-foreground">{address}</p>}
      <p className="mt-1 font-mono text-[11px] text-muted-foreground">
        {lat.toFixed(6)}, {lng.toFixed(6)}
      </p>
      <a
        href={mapsUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
      >
        <Navigation className="h-3 w-3" /> {t("detail_view_map")}
      </a>
    </div>
  );
};

export default Timesheet;

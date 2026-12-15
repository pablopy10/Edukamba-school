import { useMemo, useState, type ElementType } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  Search,
  Eye,
  EyeOff,
  RotateCcw,
  Lock,
  AlertCircle,
  GraduationCap,
  Users,
  ClipboardList,
  BookOpen,
  Presentation,
  Contact,
  PersonStanding,
  UsersRound,
  CalendarDays,
  BookMarked,
  Table2,
  CalendarCheck,
  Sparkles,
  Smartphone,
  BookOpenCheck,
  Landmark,
  TrendingUp,
  FileText,
  BarChart3,
  Clock,
  Bus,
  Utensils,
  FolderOpen,
  ExternalLink,
  Wallet,
  ScrollText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  useModules,
  moduleMeta,
  modulePlan,
  moduleDomain,
  moduleDomainOrder,
  isModuleAllowedForPlan,
  type ModuleKey,
} from "@/context/ModulesContext";
import { isProductModuleDisabled } from "@/lib/productDisabledModules";
import { showPageKpiCards } from "@/lib/nativeApp";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type StatusFilter = "all" | "visible" | "hidden" | "plan" | "locked";

const moduleIcons: Record<ModuleKey, ElementType> = {
  professores: GraduationCap,
  alunos: Users,
  matriculas: ClipboardList,
  cursos: BookOpen,
  turmas: Presentation,
  disciplinas: Contact,
  educadores: PersonStanding,
  presencas: UsersRound,
  horario: CalendarDays,
  avaliacoes: BookMarked,
  notas: Table2,
  eventos: CalendarCheck,
  extracurriculares: Sparkles,
  pedidos: Smartphone,
  material: BookOpenCheck,
  propinas: Landmark,
  cobrancas: Wallet,
  documentos_fiscais: ScrollText,
  financas: TrendingUp,
  orcamentos: FileText,
  relatorios: BarChart3,
  timesheet: Clock,
  transportes: Bus,
  refeicoes: Utensils,
  documentos: FolderOpen,
};

function sortRank(m: { enabled: boolean; allowed: boolean; platformLock: boolean }) {
  if (m.platformLock) return 3;
  if (!m.allowed) return 2;
  if (!m.enabled) return 1;
  return 0;
}

export function ModulosPanel({ embedded = false }: { embedded?: boolean }) {
  const { t, i18n } = useTranslation("pages");
  const { modules, setModule, setAll, resetDefaults, plan, isPlatformForcedOff } = useModules();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [confirmDisableAll, setConfirmDisableAll] = useState(false);

  const allRows = useMemo(() => {
    return (Object.keys(moduleMeta) as ModuleKey[])
      .filter((k) => !isProductModuleDisabled(k))
      .map((k) => {
        const meta = moduleMeta[k];
        return {
          key: k,
          path: meta.path,
          label: t(`modulos.items.${k}.label`),
          description: t(`modulos.items.${k}.description`),
          enabled: modules[k],
          platformLock: isPlatformForcedOff(k),
          requiredPlan: modulePlan[k],
          allowed: isModuleAllowedForPlan(k, plan),
          domain: moduleDomain[k],
        };
      });
  }, [modules, plan, isPlatformForcedOff, t, i18n.language]);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows
      .filter((m) => {
        if (q && !m.label.toLowerCase().includes(q) && !m.description.toLowerCase().includes(q)) {
          return false;
        }
        switch (statusFilter) {
          case "visible":
            return m.enabled && m.allowed && !m.platformLock;
          case "hidden":
            return m.allowed && !m.platformLock && !m.enabled;
          case "plan":
            return !m.allowed;
          case "locked":
            return m.platformLock;
          default:
            return true;
        }
      })
      .sort((a, b) => sortRank(a) - sortRank(b) || a.label.localeCompare(b.label, i18n.language));
  }, [allRows, search, statusFilter, i18n.language]);

  const grouped = useMemo(() => {
    return moduleDomainOrder
      .map((domain) => ({
        domain,
        items: list.filter((m) => m.domain === domain),
      }))
      .filter((g) => g.items.length > 0);
  }, [list]);

  const total = allRows.length;
  const enabledCount = allRows.filter((m) => m.enabled).length;
  const toggleableCount = allRows.filter((m) => m.allowed && !m.platformLock).length;

  const filters: { id: StatusFilter; label: string }[] = [
    { id: "all", label: t("modulos.filter_all") },
    { id: "visible", label: t("modulos.filter_visible") },
    { id: "hidden", label: t("modulos.filter_hidden") },
    { id: "plan", label: t("modulos.filter_plan") },
    { id: "locked", label: t("modulos.filter_locked") },
  ];

  const handleEnableAll = () => {
    const skipped = total - toggleableCount;
    setAll(true);
    toast.success(
      t("modulos.toast_all_on", {
        enabled: toggleableCount,
        suffix: skipped > 0 ? t("modulos.toast_all_on_skipped", { skipped }) : "",
      }),
    );
  };

  const handleDisableAll = () => {
    setAll(false);
    setConfirmDisableAll(false);
    toast.success(t("modulos.toast_all_off"));
  };

  const Toggle = ({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) => (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-pastel-blue/40",
        checked ? "bg-pastel-blue" : "bg-muted",
      )}
      aria-pressed={checked}
    >
      <span
        className={cn(
          "absolute left-0 top-1/2 h-7 w-7 -translate-y-1/2 rounded-full border border-border bg-card shadow-soft transition-transform",
          checked ? "translate-x-[20px]" : "-translate-x-[4px]",
        )}
      />
    </button>
  );

  const toolbar = (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          type="text"
          placeholder={t("modulos.search_placeholder")}
          className="h-11 w-64 rounded-full border border-border bg-card pl-11 pr-4 text-sm shadow-soft outline-none transition-[var(--transition-smooth)] focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </div>
      <button
        type="button"
        onClick={() => {
          resetDefaults();
          toast.success(t("modulos.reset_toast"));
        }}
        className="flex h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground shadow-soft transition-[var(--transition-smooth)] hover:bg-accent"
      >
        <RotateCcw className="h-4 w-4" strokeWidth={1.75} /> {t("modulos.reset")}
      </button>
    </div>
  );

  return (
    <>
      <div className="flex flex-col gap-6">
        {embedded ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-foreground">{t("modulos.title")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("modulos.subtitle", { plan: t(`modulos.plans.${plan}`) })}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{t("modulos.purpose_hint")}</p>
            </div>
            {toolbar}
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("modulos.title")}</h1>
              <p className="text-sm text-muted-foreground">
                {t("modulos.subtitle", { plan: t(`modulos.plans.${plan}`) })}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{t("modulos.purpose_hint")}</p>
            </div>
            {toolbar}
          </div>
        )}

        {showPageKpiCards() && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl bg-card p-5 shadow-card">
              <span className="inline-block rounded-full bg-pastel-blue px-3 py-1 text-xs font-medium text-pastel-blue-foreground">
                {t("modulos.kpi_total")}
              </span>
              <p className="mt-3 text-3xl font-bold text-foreground">{total}</p>
            </div>
            <div className="rounded-2xl bg-card p-5 shadow-card">
              <span className="inline-block rounded-full bg-pastel-green px-3 py-1 text-xs font-medium text-pastel-green-foreground">
                {t("modulos.kpi_active")}
              </span>
              <p className="mt-3 text-3xl font-bold text-foreground">{enabledCount}</p>
            </div>
            <div className="rounded-2xl bg-card p-5 shadow-card">
              <span className="inline-block rounded-full bg-pastel-pink px-3 py-1 text-xs font-medium text-pastel-pink-foreground">
                {t("modulos.kpi_inactive")}
              </span>
              <p className="mt-3 text-3xl font-bold text-foreground">{total - enabledCount}</p>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {t("modulos.showing", { shown: list.length, total })}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleEnableAll}
                className="flex h-10 items-center gap-2 rounded-full bg-pastel-green/60 px-4 text-sm font-medium text-pastel-green-foreground transition-colors hover:opacity-90"
              >
                <Eye className="h-4 w-4" strokeWidth={1.75} /> {t("modulos.enable_all")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDisableAll(true)}
                className="flex h-10 items-center gap-2 rounded-full bg-pastel-pink/60 px-4 text-sm font-medium text-pastel-pink-foreground transition-colors hover:opacity-90"
              >
                <EyeOff className="h-4 w-4" strokeWidth={1.75} /> {t("modulos.disable_all")}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                  statusFilter === f.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {grouped.length === 0 ? (
          <div className="rounded-2xl bg-card p-10 text-center shadow-card">
            <p className="text-sm text-muted-foreground">{t("modulos.empty_search")}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {grouped.map(({ domain, items }) => (
              <section key={domain} className="flex flex-col gap-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  {t(`modulos.groups.${domain}`)}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((m) => {
                    const Icon = moduleIcons[m.key] ?? Lock;
                    const canOpen = m.enabled && m.allowed && !m.platformLock;
                    return (
                      <div
                        key={m.key}
                        className={cn(
                          "flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-card transition-colors",
                          !m.allowed
                            ? "border-border opacity-60"
                            : m.enabled && !m.platformLock
                              ? "border-border"
                              : "border-border opacity-75",
                          m.platformLock ? "border-amber-500/40 bg-amber-500/5" : "",
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "flex h-9 w-9 items-center justify-center rounded-xl",
                                  !m.allowed
                                    ? "bg-muted text-muted-foreground"
                                    : m.enabled
                                      ? "bg-pastel-blue text-pastel-blue-foreground"
                                      : "bg-muted text-muted-foreground",
                                )}
                              >
                                {!m.allowed || m.platformLock ? (
                                  <Lock className="h-4 w-4" strokeWidth={1.75} />
                                ) : (
                                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                                )}
                              </span>
                              <h3 className="font-semibold text-foreground">{m.label}</h3>
                            </div>
                            <p className="mt-2 text-xs text-muted-foreground">{m.description}</p>
                          </div>
                          {m.allowed ? (
                            m.platformLock ? (
                              <span className="inline-flex max-w-[140px] items-center gap-1 rounded-full bg-amber-500/25 px-2.5 py-1 text-[10px] font-medium text-amber-900 dark:text-amber-100">
                                <AlertCircle className="h-3 w-3 shrink-0" /> {t("modulos.platform_blocked")}
                              </span>
                            ) : (
                              <Toggle
                                checked={m.enabled}
                                onChange={(v) => {
                                  setModule(m.key, v);
                                  toast.success(
                                    t("modulos.toggle_toast", {
                                      name: m.label,
                                      state: v ? t("modulos.toggle_on") : t("modulos.toggle_off"),
                                    }),
                                  );
                                }}
                              />
                            )
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                              <Lock className="h-3 w-3" /> {t(`modulos.plans.${m.requiredPlan}`)}
                            </span>
                          )}
                        </div>
                        <div className="mt-auto flex flex-wrap items-center gap-2">
                          {!m.allowed ? (
                            <span className="inline-block rounded-full bg-pastel-yellow px-2.5 py-1 text-[11px] font-medium text-pastel-yellow-foreground">
                              {t("modulos.available_on_plan", { plan: t(`modulos.plans.${m.requiredPlan}`) })}
                            </span>
                          ) : (
                            <span
                              className={cn(
                                "inline-block rounded-full px-2.5 py-1 text-[11px] font-medium",
                                m.platformLock
                                  ? "bg-amber-500/25 text-amber-900 dark:text-amber-100"
                                  : m.enabled
                                    ? "bg-pastel-green text-pastel-green-foreground"
                                    : "bg-pastel-pink text-pastel-pink-foreground",
                              )}
                            >
                              {m.platformLock
                                ? t("modulos.platform_lock_badge")
                                : m.enabled
                                  ? t("modulos.status_active")
                                  : t("modulos.status_inactive")}
                            </span>
                          )}
                          {canOpen && (
                            <Link
                              to={m.path}
                              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
                            >
                              {t("modulos.open")}
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <AlertDialog open={confirmDisableAll} onOpenChange={setConfirmDisableAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("modulos.disable_all_confirm_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("modulos.disable_all_confirm_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("modulos.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDisableAll}>{t("modulos.disable_all_confirm_action")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Compat: redireciona para Definições → separador Módulos. */
const Modulos = () => <Navigate to="/definicoes?tab=modulos" replace />;

export default Modulos;

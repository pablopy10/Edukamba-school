import type { ElementType } from "react";
import {
  Home,
  UsersRound,
  CalendarDays,
  BookMarked,
  Landmark,
  Table2,
  MessageCircle,
  CalendarCheck,
  Users,
  TrendingUp,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useModules, ModuleKey } from "@/context/ModulesContext";
import { useUserRole, type UserRole } from "@/hooks/useUserRole";
import { useSchoolPermissionMatrix } from "@/hooks/useSchoolPermissionMatrix";
import type { PermissionModuleKey } from "@/lib/schoolPermissionModules";
import { isNavPathAllowedForRole } from "@/lib/staffNavAccess";
import { isNativeManagerPathAllowed, isMobileAppExperience, isNativeOpsManager } from "@/lib/nativeApp";
import { useTranslation } from "react-i18next";

type NavItem = {
  icon: ElementType;
  labelKey: string;
  to: string;
  moduleKey?: ModuleKey;
  /** Se definido, basta um destes módulos estar activo. */
  anyModuleKeys?: ModuleKey[];
};

const teacherBottomNavItems: NavItem[] = [
  { icon: Home, labelKey: "nav.dashboard_short", to: "/dashboard" },
  { icon: UsersRound, labelKey: "nav.attendance", to: "/presencas", moduleKey: "presencas" },
  { icon: BookMarked, labelKey: "nav.assessments", to: "/avaliacoes", moduleKey: "avaliacoes" },
  { icon: CalendarDays, labelKey: "nav.timetable", to: "/horario", moduleKey: "horario" },
  { icon: MessageCircle, labelKey: "nav.chat", to: "/chat" },
];

const treasurerSecretaryBottomNavItems: NavItem[] = [
  { icon: Home, labelKey: "nav.dashboard_short", to: "/dashboard" },
  {
    icon: TrendingUp,
    labelKey: "nav.finance_hub",
    to: "/financeiro/cobrancas",
    anyModuleKeys: ["cobrancas", "documentos_fiscais", "financas", "orcamentos", "propinas"],
  },
  { icon: Users, labelKey: "nav.students", to: "/alunos", moduleKey: "alunos" },
  { icon: MessageCircle, labelKey: "nav.chat", to: "/chat" },
];

const managerNativeBottomNavItems: NavItem[] = [
  { icon: Home, labelKey: "nav.today", to: "/dashboard" },
  { icon: UsersRound, labelKey: "nav.attendance", to: "/presencas", moduleKey: "presencas" },
  { icon: Users, labelKey: "nav.students", to: "/alunos", moduleKey: "alunos" },
  {
    icon: TrendingUp,
    labelKey: "nav.finance_hub",
    to: "/financeiro/cobrancas",
    anyModuleKeys: ["cobrancas", "documentos_fiscais", "financas", "orcamentos", "propinas"],
  },
  { icon: MessageCircle, labelKey: "nav.chat", to: "/chat" },
];

const adminOpsBottomNavItems: NavItem[] = [
  { icon: Home, labelKey: "nav.dashboard_short", to: "/dashboard" },
  { icon: Users, labelKey: "nav.students", to: "/alunos", moduleKey: "alunos" },
  {
    icon: TrendingUp,
    labelKey: "nav.finance_hub",
    to: "/financeiro/cobrancas",
    anyModuleKeys: ["cobrancas", "documentos_fiscais", "financas", "orcamentos", "propinas"],
  },
  { icon: UsersRound, labelKey: "nav.attendance", to: "/presencas", moduleKey: "presencas" },
  { icon: MessageCircle, labelKey: "nav.chat", to: "/chat" },
];

const parentBottomNavItems: NavItem[] = [
  { icon: Home, labelKey: "nav.dashboard_short", to: "/dashboard" },
  { icon: Landmark, labelKey: "nav.tuition", to: "/propinas", moduleKey: "propinas" },
  { icon: Table2, labelKey: "nav.grades", to: "/notas", moduleKey: "notas" },
  { icon: CalendarCheck, labelKey: "nav.events", to: "/eventos", moduleKey: "eventos" },
  { icon: MessageCircle, labelKey: "nav.chat", to: "/chat" },
];

const studentBottomNavItems: NavItem[] = [
  { icon: Home, labelKey: "nav.dashboard_short", to: "/dashboard" },
  { icon: UsersRound, labelKey: "nav.attendance", to: "/presencas", moduleKey: "presencas" },
  { icon: CalendarDays, labelKey: "nav.timetable", to: "/horario", moduleKey: "horario" },
  { icon: Table2, labelKey: "nav.grades", to: "/notas", moduleKey: "notas" },
  { icon: CalendarCheck, labelKey: "nav.events", to: "/eventos", moduleKey: "eventos" },
];

function bottomNavForRole(role: Exclude<UserRole, null>): NavItem[] {
  if (role === "PARENT") return parentBottomNavItems;
  if (role === "STUDENT") return studentBottomNavItems;
  if (role === "TEACHER") return teacherBottomNavItems;
  if (isMobileAppExperience() && isNativeOpsManager(role)) return managerNativeBottomNavItems;
  if (role === "TREASURER" || role === "SECRETARY") return treasurerSecretaryBottomNavItems;
  return adminOpsBottomNavItems;
}

function routeActive(pathname: string, itemPath: string): boolean {
  if (itemPath === "/dashboard") {
    return pathname === "/dashboard" || pathname === "/";
  }
  if (itemPath === "/financeiro/cobrancas") {
    return (
      pathname.startsWith("/financeiro") ||
      pathname === "/financas" ||
      pathname.startsWith("/financas/") ||
      pathname === "/orcamentos" ||
      pathname.startsWith("/orcamentos/")
    );
  }
  return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
}

export const MobileBottomNav = () => {
  const { t } = useTranslation("common");
  const location = useLocation();
  const { modules } = useModules();
  const { role, loading } = useUserRole();
  const { canReadModule } = useSchoolPermissionMatrix();

  if (loading || role === null) {
    return (
      <nav
        aria-hidden="true"
        className="pointer-events-auto fixed bottom-0 left-0 right-0 z-[100] border-t border-border bg-card/95 backdrop-blur-md lg:hidden"
        style={{ paddingBottom: "max(0.4rem, var(--sab-r))" }}
      >
        <div className="flex justify-around px-1 pb-2 pt-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center gap-1">
              <div className="h-9 w-9 animate-pulse rounded-xl bg-muted" />
              <div className="h-2 w-10 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      </nav>
    );
  }

  const source = bottomNavForRole(role);

  const visible = source
    .filter((item) => {
      if (item.moduleKey && !modules[item.moduleKey]) return false;
      if (item.anyModuleKeys && !item.anyModuleKeys.some((k) => modules[k])) return false;
      const nativeManagerItem =
        isMobileAppExperience() && isNativeOpsManager(role) && isNativeManagerPathAllowed(item.to);
      if (!nativeManagerItem && !isNavPathAllowedForRole(role, item.to)) return false;
      if (item.moduleKey && !canReadModule(item.moduleKey as PermissionModuleKey)) return false;
      if (
        item.anyModuleKeys &&
        !item.anyModuleKeys.some((k) => canReadModule(k as PermissionModuleKey))
      ) {
        return false;
      }
      return true;
    })
    .slice(0, 5);

  if (visible.length === 0) return null;

  return (
    <nav
      className="pointer-events-auto fixed bottom-0 left-0 right-0 z-[100] border-t border-border bg-card/95 shadow-[0_-4px_24px_rgba(15,23,42,0.06)] backdrop-blur-md lg:hidden"
      style={{ paddingBottom: "max(0.3rem, var(--sab-r))" }}
      aria-label={t("nav.mobile_nav_label")}
    >
      <div className="mx-auto flex w-full justify-evenly gap-0 px-0 pb-1 pt-1">
        {visible.map((item) => {
          const Icon = item.icon;
          const active = routeActive(location.pathname, item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                "relative z-[1] flex min-h-[52px] min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-2 transition-[var(--transition-smooth)] active:opacity-90",
                active ? "text-pastel-blue-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-[var(--transition-smooth)]",
                  active ? "bg-pastel-blue text-pastel-blue-foreground shadow-soft" : "bg-transparent",
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.75} />
              </span>
              <span className="max-w-full truncate px-0.5 text-center text-[10px] font-semibold leading-tight sm:text-[11px]">
                {t(item.labelKey)}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

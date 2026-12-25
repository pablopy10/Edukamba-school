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

const NAV_SHELL_CLASS =
  "pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex justify-center px-4 lg:hidden";

const NAV_PILL_CLASS =
  "pointer-events-auto flex h-[3.65rem] w-full max-w-md items-center rounded-full bg-white px-2.5 shadow-[0_10px_30px_rgba(79,70,229,0.10),0_2px_8px_rgba(15,23,42,0.05)]";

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
        className={NAV_SHELL_CLASS}
        style={{ paddingBottom: "max(1rem, var(--sab-r))" }}
      >
        <div className={NAV_PILL_CLASS}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex flex-1 items-center justify-center">
              <div className="h-11 w-11 animate-pulse rounded-full bg-muted" />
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
      className={NAV_SHELL_CLASS}
      style={{ paddingBottom: "max(1rem, var(--sab-r))" }}
      aria-label={t("nav.mobile_nav_label")}
    >
      <div className={NAV_PILL_CLASS}>
        {visible.map((item) => {
          const Icon = item.icon;
          const active = routeActive(location.pathname, item.to);
          const label = t(item.labelKey);
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-label={label}
              title={label}
              aria-current={active ? "page" : undefined}
              className="relative z-[1] flex min-h-11 min-w-0 flex-1 touch-manipulation items-center justify-center"
            >
              <span
                className={cn(
                  "flex h-11 w-11 items-center justify-center rounded-full transition-[var(--transition-smooth)]",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-transparent text-[#8e97a8] hover:text-foreground",
                )}
              >
                <Icon className="h-[1.4rem] w-[1.4rem]" strokeWidth={active ? 2.2 : 1.9} />
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

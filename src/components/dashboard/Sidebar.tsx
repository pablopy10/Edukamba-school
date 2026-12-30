import type { ElementType } from "react";
import {
  GraduationCap,
  Home,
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
  Smartphone,
  BookOpenCheck,
  BarChart3,
  UserCircle,
  Settings,
  LogOut,
  ChevronRight,
  Sparkles,
  TrendingUp,
  Bus,
  FolderOpen,
  Landmark,
  Utensils,
  Shield,
  AlertTriangle,
  Globe2,
  MessageCircle,
  Target,
} from "lucide-react";
import { canManageSchoolComplaints } from "@/lib/schoolStaffRoles";
import { cn } from "@/lib/utils";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useModules, ModuleKey } from "@/context/ModulesContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useUserRole } from "@/hooks/useUserRole";
import { useSchoolPermissionMatrix } from "@/hooks/useSchoolPermissionMatrix";
import type { PermissionModuleKey } from "@/lib/schoolPermissionModules";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SchoolBrandMark } from "@/components/branding/SchoolBrandMark";
import {
  isDashboardRouteBlockedOnNative,
  isNativeManagerPathAllowed,
  isMobileAppExperience,
  isNativeOpsManager,
  isNativePrimaryPath,
} from "@/lib/nativeApp";
import { canOpenDefinicoesPage, isNavPathAllowedForRole } from "@/lib/staffNavAccess";
import { useTranslation } from "react-i18next";

export type NavItem = {
  icon: ElementType;
  labelKey: string;
  to: string;
  hasArrow?: boolean;
  moduleKey?: ModuleKey;
  /** Qualquer um destes módulos activo/legível basta para mostrar o item (hub Financeiro). */
  anyModuleKeys?: ModuleKey[];
  /** Só encarregado (atalho Propinas). */
  parentOnly?: boolean;
  /** Esconder para encarregado (hub staff). */
  hideForParent?: boolean;
  /** Só administrador / director (gestão de reclamações). */
  manageComplaintsOnly?: boolean;
};

type NavSection = { id: string; labelKey: string; items: NavItem[] };

const topItem: NavItem = { icon: Home, labelKey: "nav.dashboard", to: "/dashboard" };

const sections: NavSection[] = [
  {
    id: "academico",
    labelKey: "nav.section_academic",
    items: [
      { icon: GraduationCap, labelKey: "nav.teachers", to: "/professores", moduleKey: "professores" },
      { icon: Users, labelKey: "nav.students", to: "/alunos", moduleKey: "alunos" },
      { icon: ClipboardList, labelKey: "nav.enrollments", to: "/matriculas", moduleKey: "matriculas" },
      { icon: BookOpen, labelKey: "nav.courses", to: "/cursos", moduleKey: "cursos" },
      { icon: Presentation, labelKey: "nav.classes", to: "/turmas", moduleKey: "turmas" },
      { icon: Contact, labelKey: "nav.subjects", to: "/disciplinas", moduleKey: "disciplinas" },
      { icon: PersonStanding, labelKey: "nav.guardians", to: "/educadores", moduleKey: "educadores" },
      { icon: UsersRound, labelKey: "nav.attendance", to: "/presencas", moduleKey: "presencas" },
      { icon: CalendarDays, labelKey: "nav.timetable", to: "/horario", moduleKey: "horario" },
      { icon: BookMarked, labelKey: "nav.assessments", to: "/avaliacoes", moduleKey: "avaliacoes" },
      { icon: Table2, labelKey: "nav.grades", to: "/notas", moduleKey: "notas" },
      { icon: BarChart3, labelKey: "nav.reports", to: "/relatorios", moduleKey: "relatorios" },
    ],
  },
  {
    id: "operacoes",
    labelKey: "nav.section_operations",
    items: [
      { icon: CalendarCheck, labelKey: "nav.events", to: "/eventos", moduleKey: "eventos" },
      { icon: Sparkles, labelKey: "nav.extracurricular", to: "/extracurriculares", moduleKey: "extracurriculares" },
      { icon: Smartphone, labelKey: "nav.requests", to: "/pedidos", moduleKey: "pedidos" },
      {
        icon: AlertTriangle,
        labelKey: "nav.complaints",
        to: "/reclamacoes",
        manageComplaintsOnly: true,
      },
      { icon: FolderOpen, labelKey: "nav.documents", to: "/documentos", moduleKey: "documentos" },
    ],
  },
  {
    id: "servicos",
    labelKey: "nav.section_services",
    items: [
      { icon: Bus, labelKey: "nav.transport", to: "/transportes", moduleKey: "transportes" },
      { icon: Utensils, labelKey: "nav.meals", to: "/refeicoes", moduleKey: "refeicoes" },
      { icon: BookOpenCheck, labelKey: "nav.materials", to: "/material", moduleKey: "material" },
    ],
  },
  {
    id: "marketing",
    labelKey: "nav.section_marketing",
    items: [
      { icon: Globe2, labelKey: "nav.website", to: "/website", moduleKey: "website" },
      { icon: Target, labelKey: "nav.leads", to: "/leads", moduleKey: "leads" },
    ],
  },
  {
    id: "financeiro",
    labelKey: "nav.section_finance",
    items: [
      {
        icon: Landmark,
        labelKey: "nav.tuition",
        to: "/propinas",
        moduleKey: "propinas",
      },
      {
        icon: TrendingUp,
        labelKey: "nav.finance_hub",
        to: "/financeiro/cobrancas",
        hideForParent: true,
        anyModuleKeys: ["cobrancas", "documentos_fiscais", "financas", "orcamentos"],
      },
    ],
  },
];

const other: NavItem[] = [
  { icon: UserCircle, labelKey: "nav.profile", to: "/perfil" },
  { icon: Settings, labelKey: "nav.settings", to: "/definicoes" },
];

const FINANCEIRO_PATHS = ["/financeiro", "/financas", "/orcamentos"];

function routeMatchesSidebar(pathname: string, to: string): boolean {
  if (to === "/dashboard") return pathname === "/dashboard" || pathname === "/";
  if (to === "/financeiro/cobrancas") {
    return FINANCEIRO_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }
  return pathname === to || pathname.startsWith(`${to}/`);
}

function SidebarNavigation({
  onNavigate,
  scrollClassName,
  brandImgClassName = "h-12 w-auto max-w-[12rem] object-contain",
  brandWordmarkClassName,
}: {
  onNavigate?: () => void;
  scrollClassName?: string;
  brandImgClassName?: string;
  brandWordmarkClassName?: string;
}) {
  const { t } = useTranslation("common");
  const location = useLocation();
  const navigate = useNavigate();
  const { modules } = useModules();
  const { role, loading: roleLoading } = useUserRole();
  const { canReadModule } = useSchoolPermissionMatrix();

  const native = isMobileAppExperience();
  const isParent = role === "PARENT";

  const itemVisible = (item: NavItem): boolean => {
    if (native && isDashboardRouteBlockedOnNative(item.to, role)) return false;
    if (roleLoading || role === null) return false;
    const teacherAssessments = role === "TEACHER" && item.moduleKey === "avaliacoes";
    if (native && !teacherAssessments && isNativePrimaryPath(role, item.to)) return false;
    if (item.parentOnly && !isParent) return false;
    if (item.hideForParent && isParent) return false;
    const nativeManagerItem = native && isNativeOpsManager(role) && isNativeManagerPathAllowed(item.to);
    if (item.manageComplaintsOnly && !nativeManagerItem && !canManageSchoolComplaints(role)) return false;
    if (!nativeManagerItem && !isNavPathAllowedForRole(role, item.to)) return false;

    if (item.anyModuleKeys?.length) {
      const anyOn = item.anyModuleKeys.some((k) => modules[k] && canReadModule(k as PermissionModuleKey));
      if (!anyOn) return false;
      return true;
    }

    if (item.moduleKey && !modules[item.moduleKey]) return false;
    if (item.moduleKey && !canReadModule(item.moduleKey as PermissionModuleKey)) return false;
    return true;
  };

  const visibleSections = sections
    .map((section) => ({
      ...section,
      items: section.items.filter(itemVisible),
    }))
    .filter((section) => section.items.length > 0);

  const showDashboard = itemVisible(topItem);

  const visibleOther = other.filter((item) => {
    if (native && isDashboardRouteBlockedOnNative(item.to, role)) return false;
    if (roleLoading || role === null) return false;
    if (item.to === "/perfil") return isNavPathAllowedForRole(role, "/perfil");
    if (item.to === "/definicoes") return canOpenDefinicoesPage(role);
    return isNavPathAllowedForRole(role, item.to);
  });

  const superAdminNav: NavItem[] =
    !roleLoading && role === "SUPER_ADMIN"
      ? [{ icon: Shield, labelKey: "nav.super_dashboard", to: "/super" }]
      : [];

  const nativeExtras: NavItem[] =
    native && role
      ? [
          ...(isNativePrimaryPath(role, "/chat")
            ? []
            : [{ icon: MessageCircle, labelKey: "nav.chat", to: "/chat" }]),
        ].filter((item) => isNavPathAllowedForRole(role, item.to))
      : [];

  const bottomNavItems = [...nativeExtras, ...superAdminNav, ...visibleOther];

  const handleLogout = async () => {
    onNavigate?.();
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.error("Logout error", e);
    } finally {
      navigate("/", { replace: true });
      toast.success(t("nav.session_ended"));
    }
  };

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = routeMatchesSidebar(location.pathname, item.to);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        onClick={() => onNavigate?.()}
        className={cn(
          "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-[var(--transition-smooth)]",
          isActive
            ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-soft"
            : "text-sidebar-foreground hover:bg-sidebar-accent",
        )}
      >
        <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} />
        <span className="flex-1 text-left">{t(item.labelKey)}</span>
        {item.hasArrow && <ChevronRight className="h-4 w-4 opacity-60" />}
      </NavLink>
    );
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-6", scrollClassName)}>
      <div className="flex items-center justify-center px-2 pt-2">
        <SchoolBrandMark imgClassName={brandImgClassName} wordmarkClassName={brandWordmarkClassName} />
      </div>

      <div className="flex flex-col gap-5">
        {roleLoading || role === null ? (
          <div className="flex flex-col gap-1">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={`menu-skel-${i}`} className="mx-1 my-1 h-9 animate-pulse rounded-xl bg-sidebar-accent/40" />
            ))}
          </div>
        ) : (
          <>
            {showDashboard && <div className="flex flex-col gap-1">{renderItem(topItem)}</div>}
            {visibleSections.map((section) => (
              <div key={section.id} className="flex flex-col gap-1">
                <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t(section.labelKey)}
                </p>
                {section.items.map(renderItem)}
              </div>
            ))}
          </>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-1">
        <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t("nav.section_account")}
        </p>
        {roleLoading || role === null
          ? Array.from({ length: 2 }).map((_, i) => (
              <div key={`other-skel-${i}`} className="mx-1 my-1 h-9 animate-pulse rounded-xl bg-sidebar-accent/40" />
            ))
          : bottomNavItems.map(renderItem)}
        <button
          type="button"
          onClick={handleLogout}
          className={cn(
            "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-[var(--transition-smooth)]",
            "text-sidebar-foreground hover:bg-sidebar-accent",
          )}
        >
          <LogOut className="h-5 w-5 shrink-0" strokeWidth={1.75} />
          <span className="flex-1 text-left">{t("nav.logout")}</span>
        </button>
      </div>
    </div>
  );
}

export const Sidebar = () => {
  return (
    <aside className="sidebar-scroll sticky top-0 hidden h-screen max-h-screen w-64 shrink-0 overflow-y-auto border-r border-sidebar-border bg-sidebar p-5 lg:flex lg:flex-col">
      <SidebarNavigation
        scrollClassName="flex-1"
        brandImgClassName="h-20 w-auto max-w-[13.5rem] object-contain"
        brandWordmarkClassName="text-4xl"
      />
    </aside>
  );
};

export const SidebarMobileDrawer = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t } = useTranslation("common");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        overlayClassName="z-[110]"
        className="sidebar-scroll z-[110] flex w-[min(100vw,22rem)] flex-col overflow-y-auto border-sidebar-border bg-sidebar p-0 pt-[max(3rem,var(--sat-r))]"
      >
        <SheetTitle className="sr-only">{t("nav.sheet_title")}</SheetTitle>
        <SidebarNavigation onNavigate={() => onOpenChange(false)} scrollClassName="flex-1 px-5 pb-8" />
      </SheetContent>
    </Sheet>
  );
};

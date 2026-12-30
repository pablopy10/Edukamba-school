import type { UserRole } from "@/hooks/useUserRole";
import { isEnrollmentRestrictedInApp } from "@/lib/nativeApp";
import { canValidateSchoolPaymentProofs, isSchoolSettingsAdmin } from "@/lib/schoolStaffRoles";

type StaffOperationalRole = Exclude<
  UserRole,
  null | "ADMIN" | "SUPER_ADMIN" | "TEACHER" | "PARENT" | "STUDENT"
>;

/** Rotas de menu disponíveis por perfil não-admin (alinhado à matriz de permissões pedida). */
const STAFF_NAV: Record<StaffOperationalRole, readonly string[]> = {
  DIRECTOR: [
    "/dashboard",
    "/professores",
    "/alunos",
    "/matriculas",
    "/cursos",
    "/turmas",
    "/disciplinas",
    "/educadores",
    "/presencas",
    "/horario",
    "/horarios",
    "/avaliacoes",
    "/notas",
    "/eventos",
    "/propinas",
    "/financeiro",
    "/financas",
    "/orcamentos",
    "/extracurriculares",
    "/transportes",
    "/refeicoes",
    "/pedidos",
    "/reclamacoes",
    "/material",
    "/relatorios",
    "/documentos",
    "/website",
    "/leads",
    "/chat",
    "/pesquisa",
    "/notificacoes",
  ],
  SECRETARY: [
    "/dashboard",
    "/professores",
    "/alunos",
    "/matriculas",
    "/cursos",
    "/turmas",
    "/disciplinas",
    "/presencas",
    "/horario",
    "/horarios",
    "/avaliacoes",
    "/eventos",
    "/pedidos",
    "/reclamacoes",
    "/material",
    "/propinas",
    "/financeiro",
    "/financas",
    "/notas",
    "/relatorios",
    "/extracurriculares",
    "/refeicoes",
    "/documentos",
    "/website",
    "/leads",
    "/definicoes",
    "/chat",
    "/pesquisa",
    "/notificacoes",
  ],
  TREASURER: [
    "/dashboard",
    "/alunos",
    "/matriculas",
    "/material",
    "/propinas",
    "/financeiro",
    "/financas",
    "/transportes",
    "/refeicoes",
    "/chat",
    "/definicoes",
    "/pesquisa",
    "/notificacoes",
  ],
  STOCK_MANAGER: [
    "/dashboard",
    "/alunos",
    "/professores",
    "/material",
    "/chat",
    "/pesquisa",
    "/notificacoes",
  ],
  LIBRARIAN: [
    "/dashboard",
    "/alunos",
    "/professores",
    "/material",
    "/chat",
    "/pesquisa",
    "/notificacoes",
  ],
  RECEPTIONIST: [
    "/dashboard",
    "/horario",
    "/horarios",
    "/eventos",
    "/alunos",
    "/professores",
    "/pedidos",
    "/leads",
    "/website",
    "/chat",
    "/pesquisa",
    "/notificacoes",
  ],
};

function staffRoutes(role: Exclude<UserRole, null>): readonly string[] | null {
  if (role === "ADMIN" || role === "SUPER_ADMIN") return null;
  if (role === "TEACHER" || role === "PARENT" || role === "STUDENT") return null;
  return STAFF_NAV[role];
}

/** Separadores exclusivos Administrador/Super-admin (Nome/marca, plano SaaS, etc.). */
export const DEFINICOES_TAB_SETTINGS_ONLY = [
  "escola",
  "academico",
  "faturacao",
  "faturacao_eletronica",
] as const;
export type DefinicoesRestrictedTabId = (typeof DEFINICOES_TAB_SETTINGS_ONLY)[number];

/** Director gere equipa/permissões; não toca nos blocos estratégicos da escola. */
const DIRECTOR_DEFINICOES_TABS = new Set<string>([
  "utilizadores",
  "permissoes",
  "notificacoes",
  "auditoria",
  "faturacao",
  "faturacao_eletronica",
]);

const TREASURER_DEFINICOES_TABS = new Set<string>(["faturacao", "faturacao_eletronica"]);

export function canOpenDefinicoesPage(role: UserRole | null): boolean {
  if (role == null) return false;
  return (
    isSchoolSettingsAdmin(role) ||
    role === "DIRECTOR" ||
    role === "TREASURER" ||
    role === "SECRETARY"
  );
}

export function canOpenModulosPage(role: UserRole | null): boolean {
  return isSchoolSettingsAdmin(role);
}

export function isDefinicoesTabAllowed(role: UserRole | null, tabId: string): boolean {
  if (tabId === "modulos") return canOpenModulosPage(role);
  if (tabId === "campi") return role === "ADMIN" || role === "SUPER_ADMIN";
  if (role === "ADMIN" || role === "SUPER_ADMIN") return true;
  if (role === "DIRECTOR") return DIRECTOR_DEFINICOES_TABS.has(tabId);
  if (role === "TREASURER" || role === "SECRETARY") return TREASURER_DEFINICOES_TABS.has(tabId);
  return false;
}

export function normalizeNavPath(path: string): string {
  if (path === "/" || path === "") return "/dashboard";
  const p = path.replace(/\/$/, "");
  if (p === "/horarios") return "/horario";
  return p;
}

function pathMatchesNavPrefix(path: string, routePrefix: string): boolean {
  const rr = normalizeNavPath(routePrefix);
  return path === rr || path.startsWith(`${rr}/`);
}

function pathMatchesAnyPrefix(path: string, routes: readonly string[]): boolean {
  return routes.some((r) => pathMatchesNavPrefix(path, r));
}

/** Rotas de menu (prefixo) para professor — alinhado à Sidebar. */
const TEACHER_NAV_PREFIXES = [
  "/dashboard",
  "/alunos",
  "/turmas",
  "/avaliacoes",
  "/notas",
  "/presencas",
  "/horario",
  "/material",
  "/pedidos",
  "/reclamacoes",
  "/eventos",
  "/educadores",
  "/documentos",
  "/matriculas",
  "/chat",
  "/pesquisa",
  "/notificacoes",
] as const;

const PARENT_NAV_PREFIXES = [
  "/dashboard",
  "/alunos",
  "/avaliacoes",
  "/notas",
  "/horario",
  "/disciplinas",
  "/matriculas",
  "/eventos",
  "/propinas",
  "/presencas",
  "/material",
  "/professores",
  "/extracurriculares",
  "/transportes",
  "/refeicoes",
  "/documentos",
  "/reclamacoes",
  "/chat",
  "/pesquisa",
  "/notificacoes",
] as const;

/** Aluno — alinhado à Sidebar. Chat fica bloqueado na página e no menu. */
const STUDENT_NAV_PREFIXES = [
  "/dashboard",
  "/presencas",
  "/horario",
  "/avaliacoes",
  "/notas",
  "/disciplinas",
  "/eventos",
  "/material",
  "/documentos",
  "/notificacoes",
] as const;

export function isNavPathAllowedForRole(role: UserRole | null, rawPath: string): boolean {
  if (role == null) return false;
  const path = normalizeNavPath(rawPath);
  if (role === "ADMIN" || role === "SUPER_ADMIN") return true;
  if (pathMatchesNavPrefix(path, "/matriculas") && isEnrollmentRestrictedInApp(role)) return false;
  if (pathMatchesNavPrefix(path, "/perfil")) return true;
  // Deep-links de notificação: qualquer membro (exceto aluno) pode ver as próprias.
  if (pathMatchesNavPrefix(path, "/reclamacoes") && role !== "STUDENT") return true;
  const list = staffRoutes(role);
  if (list !== null && list.length > 0) {
    return pathMatchesAnyPrefix(path, list);
  }
  if (role === "TEACHER") return pathMatchesAnyPrefix(path, TEACHER_NAV_PREFIXES);
  if (role === "PARENT") return pathMatchesAnyPrefix(path, PARENT_NAV_PREFIXES);
  if (role === "STUDENT") return pathMatchesAnyPrefix(path, STUDENT_NAV_PREFIXES);
  return false;
}

/** Encarregados: propinas e histórico fiscal; staff financeiro: todas as áreas de cobrança nas páginas de domínio. Estudantes sem menu de cobranças. */
export function canOpenPagamentosPage(role: UserRole | null, isParent: boolean): boolean {
  if (isParent) return true;
  if (role == null) return false;
  if (role === "STUDENT") return false;
  return canValidateSchoolPaymentProofs(role);
}

/** Hub Financeiro (Cobranças + Documentos fiscais) — só staff com funções de tesouraria; não encarregados. */
export function canOpenFinanceiroPage(role: UserRole | null): boolean {
  if (role == null) return false;
  return canValidateSchoolPaymentProofs(role);
}


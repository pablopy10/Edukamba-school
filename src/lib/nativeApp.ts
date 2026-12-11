import { Capacitor } from "@capacitor/core";
import type { UserRole } from "@/hooks/useUserRole";

/** Site onde o trabalho de gabinete continua. */
export const WEB_APP_ORIGIN = "https://www.edukamba.com";

/** App instalada (Capacitor shell iOS/Android), não browser web. */
export function isNativeMobileApp(): boolean {
  return Capacitor.isNativePlatform();
}

/** Cartões de indicadores/KPI no topo das páginas — só na web; ocultos na app Capacitor (iOS/Android). */
export function showPageKpiCards(): boolean {
  return !Capacitor.isNativePlatform();
}

/**
 * Botão flutuante de adicionar na app nativa: canto inferior direito do ecrã,
 * acima da bottom navigation (alinhado ao padding do main).
 * Usar com `NativeMobileFabPortal` — o outlet animado usa `transform` e quebraria `fixed`.
 * Cores: tema (`Button` default / primary).
 */
export const NATIVE_MOBILE_FAB_BUTTON_CLASSNAME =
  "fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px)+0.75rem)] right-[max(1.25rem,env(safe-area-inset-right,0px))] z-[90] size-14 shrink-0 rounded-2xl bg-primary text-primary-foreground shadow-lg hover:bg-primary/90";

/** Rotas do dashboard não disponíveis na app Capacitor para quem não é gestor (menu + acesso directo). */
const NATIVE_BLOCKED_ROUTE_PREFIXES = [
  "/relatorios",
  "/timesheet",
  "/modulos",
  "/definicoes",
] as const;

/** Gestor escolar: a app é o dia, não o site. */
const NATIVE_OPS_MANAGER_ROLES = ["ADMIN", "DIRECTOR", "SECRETARY", "TREASURER"] as const;

/** Consulta e acção do dia. Tudo o resto abre no computador. */
const NATIVE_MANAGER_ALLOWED_PREFIXES = [
  "/dashboard",
  "/onboarding",
  "/alunos",
  "/presencas",
  "/financeiro/cobrancas",
  "/propinas",
  "/pedidos",
  "/reclamacoes",
  "/chat",
  "/notificacoes",
  "/eventos",
  "/perfil",
  "/pesquisa",
  "/documentos/assinar",
] as const;

export function normalizeAppPath(pathname: string): string {
  const path = (pathname.split("?")[0] ?? pathname).trim().replace(/\/$/, "");
  return path || "/";
}

export function isNativeOpsManager(role: UserRole): boolean {
  return role != null && (NATIVE_OPS_MANAGER_ROLES as readonly string[]).includes(role);
}

/** Rota que o gestor pode abrir dentro da app. */
export function isNativeManagerPathAllowed(pathname: string): boolean {
  const path = normalizeAppPath(pathname);
  if (path === "/propinas/historico" || path.startsWith("/propinas/historico/")) return false;
  return NATIVE_MANAGER_ALLOWED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

/** Bloqueia pathname na app nativa (exact ou sub-rota). Na web nunca bloqueia. */
export function isDashboardRouteBlockedOnNative(pathname: string, role: UserRole = null): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  if (isNativeOpsManager(role)) return !isNativeManagerPathAllowed(pathname);
  const path = normalizeAppPath(pathname);
  return NATIVE_BLOCKED_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

/** Destinos da barra de baixo. A gaveta não os repete. */
export function nativePrimaryPaths(role: UserRole): string[] {
  if (role === "PARENT") return ["/dashboard", "/propinas", "/notas", "/eventos", "/chat"];
  if (role === "STUDENT") return ["/dashboard", "/presencas", "/horario", "/notas", "/eventos"];
  if (role === "TEACHER") return ["/dashboard", "/presencas", "/avaliacoes", "/horario", "/chat"];
  if (isNativeOpsManager(role)) return ["/dashboard", "/presencas", "/alunos", "/financeiro/cobrancas", "/chat"];
  if (role === "TREASURER" || role === "SECRETARY") {
    return ["/dashboard", "/financeiro/cobrancas", "/alunos", "/chat"];
  }
  if (role === "ADMIN" || role === "DIRECTOR" || role === "SUPER_ADMIN") {
    return ["/dashboard", "/alunos", "/financeiro/cobrancas", "/presencas", "/chat"];
  }
  return ["/dashboard"];
}

export function isNativePrimaryPath(role: UserRole, pathname: string): boolean {
  const path = normalizeAppPath(pathname);
  return nativePrimaryPaths(role).some((item) => path === item || path.startsWith(`${item}/`));
}

export function desktopUrlForPath(pathname: string): string {
  const path = normalizeAppPath(pathname);
  return `${WEB_APP_ORIGIN}${path === "/" ? "" : path}`;
}

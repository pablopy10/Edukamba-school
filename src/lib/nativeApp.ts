import { Capacitor } from "@capacitor/core";
import type { UserRole } from "@/hooks/useUserRole";

/** Site onde o trabalho de gabinete continua. */
export const WEB_APP_ORIGIN = "https://www.edukamba.com";

/** App instalada (Capacitor shell iOS/Android), não browser web. */
export function isNativeMobileApp(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * PWA instalada (Add to Home Screen / Instalar app).
 * `navigator.standalone` cobre Safari iOS; `display-mode: standalone` cobre Chrome/Edge/Android.
 */
export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
    if (window.matchMedia("(display-mode: fullscreen)").matches) return true;
    if (window.matchMedia("(display-mode: minimal-ui)").matches) return true;
  } catch {
    /* matchMedia indisponível */
  }
  return false;
}

/**
 * Shell “app instalada”: Capacitor OU PWA standalone.
 * Usar para layout, permissões de rotas, bottom nav e KPIs — paridade Capacitor/PWA.
 */
export function isMobileAppExperience(): boolean {
  return isNativeMobileApp() || isStandalonePwa();
}

/** Cartões de indicadores/KPI no topo — ocultos no shell app (Capacitor ou PWA). */
export function showPageKpiCards(): boolean {
  return !isMobileAppExperience();
}

/** Na app, o professor não consulta matrículas, nem pela pesquisa ou ficha do aluno. */
export function isEnrollmentRestrictedInApp(role: UserRole): boolean {
  return role === "TEACHER" && isMobileAppExperience();
}

/**
 * Botão flutuante de adicionar na app nativa: canto inferior direito do ecrã,
 * acima da bottom navigation (alinhado ao padding do main).
 * Usar com `NativeMobileFabPortal` — o outlet animado usa `transform` e quebraria `fixed`.
 * Cores: tema (`Button` default / primary).
 */
/** Usa `--sab-r` / `--sar-r` (mesmo contrato que bottom nav / main padding). */
export const NATIVE_MOBILE_FAB_BUTTON_CLASSNAME =
  "fixed bottom-[calc(var(--mobile-bottom-nav-h)+max(1rem,var(--sab-r))+0.85rem)] right-[max(1.25rem,var(--sar-r))] z-[90] size-14 shrink-0 rounded-2xl bg-primary text-primary-foreground shadow-lg hover:bg-primary/90";

/** FAB com texto (ex.: «+ Inscrever») no portal do encarregado. */
export const NATIVE_MOBILE_FAB_LABELED_BUTTON_CLASSNAME =
  "fixed bottom-[calc(var(--mobile-bottom-nav-h)+max(1rem,var(--sab-r))+0.85rem)] right-[max(1.25rem,var(--sar-r))] z-[90] h-14 shrink-0 rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg hover:bg-primary/90";

/** Rotas do dashboard não disponíveis no shell app para quem não é gestor (menu + acesso directo). */
export const NATIVE_BLOCKED_ROUTE_PREFIXES = [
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

/** Bloqueia pathname no shell app (Capacitor ou PWA). No site desktop nunca bloqueia. */
export function isDashboardRouteBlockedOnNative(pathname: string, role: UserRole = null): boolean {
  if (!isMobileAppExperience()) return false;
  if (isNativeOpsManager(role)) return !isNativeManagerPathAllowed(pathname);
  const path = normalizeAppPath(pathname);
  return NATIVE_BLOCKED_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

/** Destinos da barra de baixo. A gaveta só repete Avaliações para o professor. */
export function nativePrimaryPaths(role: UserRole): string[] {
  if (role === "PARENT") return ["/dashboard", "/propinas", "/notas", "/eventos", "/chat"];
  if (role === "STUDENT") return ["/dashboard", "/presencas", "/horario", "/notas", "/eventos"];
  if (role === "TEACHER") return ["/dashboard", "/presencas", "/avaliacoes", "/horario", "/chat"];
  if (isNativeOpsManager(role) || role === "SUPER_ADMIN") {
    return ["/dashboard", "/presencas", "/alunos", "/financeiro/cobrancas", "/chat"];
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

/** Marca o documento para CSS partilhado Capacitor/PWA (safe-area, etc.). */
export function applyMobileAppExperienceClass(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (isNativeMobileApp()) {
    root.classList.add("capacitor-native");
  }
  if (isStandalonePwa()) {
    root.classList.add("pwa-standalone");
  }
}

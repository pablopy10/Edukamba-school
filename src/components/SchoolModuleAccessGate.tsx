import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useModules, type ModuleKey } from "@/context/ModulesContext";
import { useUserRole } from "@/hooks/useUserRole";
import { useSchoolPermissionMatrix } from "@/hooks/useSchoolPermissionMatrix";
import { pathToPermissionModule } from "@/lib/schoolPermissionPathMap";
import type { PermissionModuleKey } from "@/lib/schoolPermissionModules";
import {
  canOpenDefinicoesPage,
  canOpenFinanceiroPage,
  canOpenModulosPage,
  canOpenPagamentosPage,
  isNavPathAllowedForRole,
  normalizeNavPath,
} from "@/lib/staffNavAccess";

function isRouteModuleKey(mod: PermissionModuleKey): mod is ModuleKey {
  return mod !== "modulos" && mod !== "definicoes";
}

/**
 * Bloqueia o URL com as mesmas regras do menu: navegação do perfil,
 * módulo ligado na escola e `can_read` da matriz.
 */
export function SchoolModuleAccessGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { role, loading: roleLoading } = useUserRole();
  const { canReadModule, loading: permLoading } = useSchoolPermissionMatrix();
  const { modules, prefsReady } = useModules();

  const path = normalizeNavPath(location.pathname);
  const mod = pathToPermissionModule(path);

  if (roleLoading || permLoading || !prefsReady) {
    return (
      <div className="flex min-h-[30vh] items-center justify-center py-12">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const deny = <Navigate to="/dashboard" replace state={{ fromDenied: location.pathname }} />;

  if (path.startsWith("/definicoes")) {
    return canOpenDefinicoesPage(role) ? <>{children}</> : deny;
  }
  if (path.startsWith("/modulos")) {
    return canOpenModulosPage(role) ? <>{children}</> : deny;
  }

  const schoolModuleOff =
    mod != null && isRouteModuleKey(mod) && modules[mod] === false;
  if (schoolModuleOff) return deny;

  if (role === "ADMIN" || role === "SUPER_ADMIN") return <>{children}</>;

  if (path.startsWith("/financeiro")) {
    if (!canOpenFinanceiroPage(role)) return deny;
  } else if (path.startsWith("/propinas")) {
    if (!canOpenPagamentosPage(role, role === "PARENT")) return deny;
  } else if (!isNavPathAllowedForRole(role, path)) {
    return deny;
  }

  if (mod != null && !canReadModule(mod)) return deny;

  return <>{children}</>;
}

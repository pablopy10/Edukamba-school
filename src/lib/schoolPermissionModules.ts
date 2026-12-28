import type { Database } from "@/integrations/supabase/types";
import { moduleMeta, type ModuleKey as AppRouteModuleKey } from "@/context/ModulesContext";
import { isProductModuleDisabled } from "@/lib/productDisabledModules";

export type SchoolUserRole = Database["public"]["Enums"]["user_role"];

export type PermissionModuleKey = AppRouteModuleKey | "modulos" | "definicoes";

export type ModulePermissionFlags = {
  can_read: boolean;
  can_write: boolean;
  can_delete: boolean;
};

/** Ordem estável coincide com Definições e com o gate de navegação. */
export const PERMISSION_ROUTE_ORDER: readonly AppRouteModuleKey[] = [
  "professores",
  "alunos",
  "matriculas",
  "cursos",
  "turmas",
  "disciplinas",
  "educadores",
  "presencas",
  "horario",
  "avaliacoes",
  "notas",
  "eventos",
  "propinas",
  "cobrancas",
  "documentos_fiscais",
  "extracurriculares",
  "transportes",
  "refeicoes",
  "pedidos",
  "material",
  "documentos",
  "financas",
  "orcamentos",
  "relatorios",
  "website",
  "leads",
] as const;

export const ADMIN_ONLY_PERMISSION_MODULES: readonly PermissionModuleKey[] = ["modulos", "definicoes"];

/** Serviços fora do menu e do acesso do professor. */
export const TEACHER_BLOCKED_MODULES: readonly PermissionModuleKey[] = [
  "extracurriculares",
  "transportes",
  "refeicoes",
];

export function isTeacherBlockedModule(mod: PermissionModuleKey): boolean {
  return TEACHER_BLOCKED_MODULES.includes(mod);
}

export function allPermissionModuleKeys(): PermissionModuleKey[] {
  return [
    ...PERMISSION_ROUTE_ORDER.filter((k) => !isProductModuleDisabled(k)),
    ...ADMIN_ONLY_PERMISSION_MODULES,
  ];
}

export function fullAccessMatrix(): Record<PermissionModuleKey, ModulePermissionFlags> {
  const m = {} as Record<PermissionModuleKey, ModulePermissionFlags>;
  for (const key of allPermissionModuleKeys()) {
    m[key] = { can_read: true, can_write: true, can_delete: true };
  }
  return m;
}

/** Valores por omissão (antes de gravar linhas na BD) para cada função. */
export function getDefaultRoleModulePermission(
  role: SchoolUserRole,
  mod: PermissionModuleKey,
): ModulePermissionFlags {
  const FULL = (): ModulePermissionFlags => ({
    can_read: true,
    can_write: true,
    can_delete: true,
  });
  const R = (): ModulePermissionFlags => ({
    can_read: true,
    can_write: false,
    can_delete: false,
  });
  const RW = (): ModulePermissionFlags => ({
    can_read: true,
    can_write: true,
    can_delete: false,
  });
  const N = (): ModulePermissionFlags => ({
    can_read: false,
    can_write: false,
    can_delete: false,
  });

  if (role === "ADMIN" || role === "SUPER_ADMIN") return FULL();

  if (role === "DIRECTOR") {
    if (mod === "modulos") return N();
    if (mod === "definicoes") return R();
    return FULL();
  }

  if (role === "SECRETARY") {
    const academicRw = [
      "alunos",
      "turmas",
      "cursos",
      "disciplinas",
      "horario",
      "matriculas",
      "pedidos",
      "website",
      "leads",
    ].includes(mod);
    if (academicRw) return RW();
    if (mod === "cobrancas" || mod === "documentos_fiscais") return RW();
    if (mod === "propinas" || mod === "notas" || mod === "relatorios" || mod === "financas" || mod === "definicoes")
      return R();
    if (
      mod === "modulos" ||
      mod === "transportes" ||
      mod === "timesheet" ||
      mod === "educadores"
    )
      return N();
    if (mod === "presencas" || mod === "professores" || mod === "extracurriculares" || mod === "avaliacoes" || mod === "material")
      return R();
    return R();
  }

  if (role === "TREASURER") {
    if (
      mod === "propinas" ||
      mod === "financas" ||
      mod === "cobrancas" ||
      mod === "documentos_fiscais" ||
      mod === "orcamentos" ||
      mod === "transportes" ||
      mod === "refeicoes"
    )
      return RW();
    if (mod === "alunos" || mod === "matriculas" || mod === "material" || mod === "definicoes") return R();
    if (mod === "notas" || mod === "avaliacoes") return N();
    return N();
  }

  if (role === "STOCK_MANAGER" || role === "LIBRARIAN") {
    if (mod === "material") return RW();
    if (mod === "alunos" || mod === "professores") return R();
    if (
      mod === "financas" ||
      mod === "cobrancas" ||
      mod === "documentos_fiscais" ||
      mod === "notas" ||
      mod === "turmas" ||
      mod === "avaliacoes"
    )
      return N();
    return N();
  }

  if (role === "RECEPTIONIST") {
    if (mod === "horario" || mod === "eventos" || mod === "professores") return R();
    if (mod === "alunos") return R();
    if (mod === "leads") return RW();
    if (mod === "website") return R();
    if (mod === "pedidos") return RW();
    if (
      mod === "propinas" ||
      mod === "financas" ||
      mod === "cobrancas" ||
      mod === "documentos_fiscais" ||
      mod === "matriculas" ||
      mod === "notas" ||
      mod === "avaliacoes"
    )
      return N();
    return N();
  }

  if (role === "TEACHER") {
    const readable = [
      "alunos",
      "turmas",
      "avaliacoes",
      "notas",
      "presencas",
      "horario",
      "material",
      "pedidos",
      "eventos",
      "educadores",
      "documentos",
      "matriculas",
    ].includes(mod);
    const writable = ["avaliacoes", "presencas", "eventos", "material"].includes(mod);
    return {
      can_read: readable,
      can_write: readable && writable,
      can_delete: false,
    };
  }

  if (role === "PARENT") {
    // Alinhado a PARENT_NAV_PREFIXES / bottom nav (inclui notas — sem isto o gate redirecciona ao dashboard).
    return {
      can_read: [
        "alunos",
        "avaliacoes",
        "notas",
        "horario",
        "disciplinas",
        "matriculas",
        "eventos",
        "propinas",
        "presencas",
        "material",
        "professores",
        "extracurriculares",
        "transportes",
        "refeicoes",
        "documentos",
        "reclamacoes",
      ].includes(mod),
      can_write: false,
      can_delete: false,
    };
  }

  if (role === "STUDENT") {
    return {
      can_read: [
        "avaliacoes",
        "notas",
        "horario",
        "disciplinas",
        "presencas",
        "eventos",
        "material",
        "documentos",
      ].includes(mod),
      can_write: false,
      can_delete: false,
    };
  }

  return R();
}

export function matrixFromDefaultsOnly(role: SchoolUserRole): Record<PermissionModuleKey, ModulePermissionFlags> {
  const out = {} as Record<PermissionModuleKey, ModulePermissionFlags>;
  for (const key of allPermissionModuleKeys()) {
    out[key] = getDefaultRoleModulePermission(role, key);
  }
  return out;
}

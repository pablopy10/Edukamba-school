import { useSchoolPermissionMatrix } from "@/hooks/useSchoolPermissionMatrix";
import type { PermissionModuleKey } from "@/lib/schoolPermissionModules";

/** Leitura / escrita / eliminação do módulo, já resolvidas pela matriz da escola. */
export function useModuleAccess(moduleKey: PermissionModuleKey) {
  const { canReadModule, canEditModule, canDeleteModule, loading } = useSchoolPermissionMatrix();
  return {
    loading,
    canRead: canReadModule(moduleKey),
    canWrite: canEditModule(moduleKey),
    canDelete: canDeleteModule(moduleKey),
  };
}

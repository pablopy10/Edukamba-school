/** Módulos desactivados no produto até uma versão futura. */
export const PRODUCT_DISABLED_MODULE_KEYS = ["timesheet"] as const;

export function isProductModuleDisabled(key: string): boolean {
  return (PRODUCT_DISABLED_MODULE_KEYS as readonly string[]).includes(key);
}

import { queryClient } from "@/lib/queryClient";

export const TENANT_CHANGED_EVENT = "edukamba:tenant-changed";

export function broadcastTenantChanged(): void {
  if (typeof window === "undefined") return;
  void queryClient.invalidateQueries();
  window.dispatchEvent(new Event(TENANT_CHANGED_EVENT));
}

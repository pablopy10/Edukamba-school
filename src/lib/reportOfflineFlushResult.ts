import type { TFunction } from "i18next";
import type { OfflineFlushResult } from "@/hooks/useOfflineSync";

type FlushToast = (opts: {
  title: string;
  description?: string;
  variant?: "destructive";
}) => void;

/** Feedback comum do «Sincronizar agora» (barra de estado e popover). */
export function reportOfflineFlushResult(
  result: OfflineFlushResult,
  t: TFunction,
  toast: FlushToast,
): void {
  const { successCount, remainingPending, blocked, httpStatus } = result;
  if (remainingPending === 0) return;

  if (successCount === 0) {
    if (blocked === "no_session") {
      toast({
        title: t("sync.toast_session_title"),
        description: t("sync.toast_session_desc", { count: remainingPending }),
        variant: "destructive",
      });
      return;
    }
    if (blocked === "no_network") {
      toast({
        title: t("sync.toast_server_unreachable_title"),
        description: t("sync.toast_server_unreachable_desc"),
        variant: "destructive",
      });
      return;
    }
    const detail =
      httpStatus === 409
        ? t("sync.toast_conflict_detail", { count: remainingPending })
        : httpStatus === 400
          ? t("sync.toast_bad_request_detail", { count: remainingPending })
          : httpStatus !== undefined
            ? t("sync.toast_http_detail", { status: httpStatus, count: remainingPending })
            : t("sync.toast_generic_detail", { count: remainingPending });
    toast({
      title: t("sync.toast_sync_failed_title"),
      description: detail,
      variant: "destructive",
    });
    return;
  }

  toast({
    title: t("sync.toast_partial_title"),
    description: t("sync.toast_partial_desc", { success: successCount, remaining: remainingPending }),
    variant: "destructive",
  });
}

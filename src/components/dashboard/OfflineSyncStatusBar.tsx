import { Cloud, Loader2, WifiOff } from "lucide-react";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { reportOfflineFlushResult } from "@/lib/reportOfflineFlushResult";

/** Estado resumido da fila REST offline (presenças, notas, etc.). */
export function OfflineSyncStatusBar({ className }: { className?: string }) {
  const { t } = useTranslation("common");
  const { pendingCount, syncing, syncMode, syncNow, networkAvailableForSync } = useOfflineSync();

  const hasQueue = pendingCount > 0;
  const showOffline = !networkAvailableForSync;
  const showManual = syncMode === "manual" && (hasQueue || showOffline);

  if (!hasQueue && !syncing && !showOffline) {
    return null;
  }

  const label = syncing
    ? t("sync.btn_syncing")
    : showOffline && !hasQueue
      ? t("sync.status_offline")
      : hasQueue
        ? t("sync.status_pending", { count: pendingCount })
        : t("sync.status_offline");

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium",
        showOffline
          ? "border-amber-500/55 bg-amber-500/[0.17] text-amber-900 dark:text-amber-100"
          : hasQueue
            ? "border-amber-500/40 bg-amber-500/12 text-amber-900 dark:text-amber-100"
            : "border-border bg-muted/50 text-muted-foreground",
        className,
      )}
    >
      {syncing ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden />
      ) : showOffline ? (
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      ) : (
        <Cloud className="h-3.5 w-3.5 shrink-0 fill-amber-400/85 text-amber-600 dark:fill-amber-500/50 dark:text-amber-300" aria-hidden />
      )}
      <span className="min-w-0 flex-1">{label}</span>
      {(showManual || hasQueue) && !syncing && networkAvailableForSync && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7 shrink-0 px-2 text-[11px]"
          onClick={() => {
            void syncNow().then((result) => {
              reportOfflineFlushResult(result, t, toast);
            });
          }}
        >
          {t("sync.btn_sync_now")}
        </Button>
      )}
    </div>
  );
}

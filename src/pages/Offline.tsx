import { WifiOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";

/** Página de fallback do Service Worker quando não há rede nem cache de navegação. */
export default function Offline() {
  const { t } = useTranslation("common");

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
        <WifiOff className="h-7 w-7" aria-hidden />
      </div>
      <div className="max-w-sm space-y-2">
        <h1 className="text-lg font-semibold tracking-tight">{t("pwa.offline_title")}</h1>
        <p className="text-sm text-muted-foreground">{t("pwa.offline_desc")}</p>
      </div>
      <Button type="button" className="gap-2" onClick={() => window.location.assign("/")}>
        <RefreshCw className="h-4 w-4" />
        {t("pwa.offline_retry")}
      </Button>
    </div>
  );
}

import { Link } from "react-router-dom";
import { Monitor } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { desktopUrlForPath } from "@/lib/nativeApp";

/** Trabalho de gabinete: a app explica e abre o mesmo caminho no site. */
export function ContinueOnComputer({ pathname }: { pathname: string }) {
  const { t } = useTranslation("common");
  const href = desktopUrlForPath(pathname);

  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-pastel-blue text-pastel-blue-foreground">
        <Monitor className="h-7 w-7" strokeWidth={1.75} />
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-foreground">{t("nativeDesktop.title")}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{t("nativeDesktop.body")}</p>
      </div>
      <Button asChild className="h-11 w-full rounded-xl">
        <a href={href} target="_blank" rel="noopener noreferrer">
          {t("nativeDesktop.open")}
        </a>
      </Button>
      <Link to="/dashboard" className="text-sm font-semibold text-primary">
        {t("nativeDesktop.back")}
      </Link>
    </div>
  );
}

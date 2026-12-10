import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { writeTabSearchParam } from "@/lib/syncTabSearchParam";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { AlertTriangle, CheckCircle2, ChevronDown, Circle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  requestAgtSeriesForYear,
  uploadSchoolAgtKey,
} from "@/lib/fiscal/agtFeV2/invokeAgtElectronicBilling";

type Props = {
  schoolId: string;
  schoolNif?: string | null;
};

type AgtSchoolState = {
  agt_fe_enabled: boolean;
  agt_establishment_number: string;
  agt_eac_code: string | null;
  agt_fe_environment: "homologation" | "production";
  agt_key_uploaded_at: string | null;
  has_private_key: boolean;
};

/**
 * Painel FE v2.0 — guia operacional + chave do contribuinte + séries AGT.
 */
export function AgtFeV2SetupCard({ schoolId, schoolNif }: Props) {
  const { t } = useTranslation("pages", { keyPrefix: "definicoes.agt_fe" });
  const [, setSearchParams] = useSearchParams();
  const goDefinicoesTab = (tab: string) => writeTabSearchParam(setSearchParams, tab);
  const [privatePem, setPrivatePem] = useState("");
  const [publicPem, setPublicPem] = useState("");
  const [establishment, setEstablishment] = useState("SEDE");
  const [eac, setEac] = useState("");
  const [environment, setEnvironment] = useState<"homologation" | "production">("homologation");
  const [busy, setBusy] = useState(false);
  const [loadingState, setLoadingState] = useState(true);
  const [agtState, setAgtState] = useState<AgtSchoolState | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const nifOk = Boolean(schoolNif?.trim());
  const keyOk = Boolean(agtState?.has_private_key || agtState?.agt_fe_enabled);
  const feReady = nifOk && keyOk;

  const loadState = useCallback(async () => {
    setLoadingState(true);
    const { data, error } = await supabase
      .from("schools")
      .select(
        "agt_fe_enabled, agt_establishment_number, agt_eac_code, agt_fe_environment, agt_key_uploaded_at, agt_encrypted_private_key",
      )
      .eq("id", schoolId)
      .maybeSingle();
    setLoadingState(false);
    if (error || !data) {
      setAgtState(null);
      return;
    }
    const env =
      data.agt_fe_environment === "production" ? "production" : "homologation";
    const establishmentNumber = data.agt_establishment_number?.trim() || "SEDE";
    const eacCode = data.agt_eac_code ?? "";
    setEstablishment(establishmentNumber);
    setEac(eacCode);
    setEnvironment(env);
    setAgtState({
      agt_fe_enabled: data.agt_fe_enabled === true,
      agt_establishment_number: establishmentNumber,
      agt_eac_code: eacCode || null,
      agt_fe_environment: env,
      agt_key_uploaded_at: data.agt_key_uploaded_at,
      has_private_key: Boolean(data.agt_encrypted_private_key),
    });
  }, [schoolId]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const saveKey = async () => {
    setBusy(true);
    try {
      await uploadSchoolAgtKey({
        schoolId,
        privateKeyPem: privatePem,
        publicKeyPem: publicPem || undefined,
        establishmentNumber: establishment || "SEDE",
        eacCode: eac || undefined,
        environment,
      });
      toast({
        title: t("toast_key_saved_title"),
        description: t("toast_key_saved_desc"),
      });
      setPrivatePem("");
      setPublicPem("");
      await loadState();
    } catch (e) {
      toast({
        title: t("toast_key_error_title"),
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const requestSeries = async () => {
    setBusy(true);
    try {
      const year = new Date().getFullYear();
      const years = [year];
      const today = new Date();
      if (today.getMonth() === 11 && today.getDate() > 15) years.push(year + 1);

      for (const y of years) {
        await requestAgtSeriesForYear(schoolId, y);
      }
      toast({
        title: t("toast_series_title"),
        description: t("toast_series_desc", { years: years.join(" e ") }),
      });
    } catch (e) {
      toast({
        title: t("toast_series_error_title"),
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const ChecklistItem = ({
    ok,
    label,
    hint,
  }: {
    ok: boolean;
    label: string;
    hint?: string;
  }) => (
    <li className="flex items-start gap-2">
      {ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-pastel-green-foreground" />
      ) : (
        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      )}
      <div>
        <p className={cn("text-sm font-medium", ok ? "text-foreground" : "text-muted-foreground")}>
          {label}
        </p>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <Collapsible open={guideOpen} onOpenChange={setGuideOpen}>
        <Card>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left transition-colors hover:bg-muted/40"
              aria-expanded={guideOpen}
            >
              <CardTitle className="text-base">{t("guide_title")}</CardTitle>
              <ChevronDown
                className={cn(
                  "h-5 w-5 shrink-0 text-muted-foreground transition-transform",
                  guideOpen && "rotate-180",
                )}
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <CardContent className="space-y-4 border-t border-border pt-4">
              <p className="text-sm text-muted-foreground">{t("guide_intro")}</p>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
                <li>{t("guide_step_nif")}</li>
                <li>{t("guide_step_external")}</li>
                <li>{t("guide_step_portal_key")}</li>
                <li>{t("guide_step_save")}</li>
                <li>{t("guide_step_series")}</li>
                <li>{t("guide_step_emit")}</li>
                <li>{t("guide_step_status")}</li>
              </ol>

              <div className="rounded-xl border border-border bg-muted/30 p-4">
                <p className="mb-3 text-sm font-semibold text-foreground">{t("checklist_title")}</p>
                {loadingState ? (
                  <p className="text-xs text-muted-foreground">{t("loading")}</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    <ChecklistItem
                      ok={nifOk}
                      label={t("check_nif")}
                      hint={!nifOk ? t("check_nif_hint") : undefined}
                    />
                    <ChecklistItem
                      ok={keyOk}
                      label={t("check_key")}
                      hint={
                        keyOk && agtState?.agt_key_uploaded_at
                          ? t("check_key_ok_hint")
                          : !keyOk
                            ? t("check_key_hint")
                            : undefined
                      }
                    />
                  </ul>
                )}
                {!loadingState && !feReady && (
                  <p className="mt-3 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {t("checklist_incomplete")}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <Button type="button" variant="outline" size="sm" onClick={() => goDefinicoesTab("escola")}>
                    {t("link_escola")}
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/financeiro/documentos">{t("link_documentos")}</Link>
                  </Button>
                </div>
              </div>

              <div className="rounded-xl border border-border p-4">
                <p className="text-sm font-semibold text-foreground">{t("auto_title")}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t("auto_body")}</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                  <li>{t("auto_point_emit")}</li>
                  <li>{t("auto_point_poll")}</li>
                  <li>{t("auto_point_best_effort")}</li>
                </ul>
              </div>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("setup_title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("setup_intro")}</p>

          <div className="grid gap-2">
            <Label htmlFor="agt-priv">{t("label_private")}</Label>
            <Textarea
              id="agt-priv"
              rows={5}
              placeholder="-----BEGIN RSA PRIVATE KEY-----"
              value={privatePem}
              onChange={(e) => setPrivatePem(e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="agt-pub">{t("label_public")}</Label>
            <Textarea
              id="agt-pub"
              rows={3}
              placeholder="-----BEGIN PUBLIC KEY-----"
              value={publicPem}
              onChange={(e) => setPublicPem(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="grid gap-2">
              <Label htmlFor="agt-est">{t("label_establishment")}</Label>
              <Input
                id="agt-est"
                value={establishment}
                onChange={(e) => setEstablishment(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">{t("help_establishment")}</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="agt-eac">{t("label_cae")}</Label>
              <Input
                id="agt-eac"
                value={eac}
                onChange={(e) => setEac(e.target.value)}
                placeholder={t("placeholder_cae")}
              />
              <p className="text-[11px] text-muted-foreground">{t("help_cae")}</p>
            </div>
            <div className="grid gap-2">
              <Label>{t("label_environment")}</Label>
              <Select
                value={environment}
                onValueChange={(v) => setEnvironment(v as "homologation" | "production")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="homologation">{t("env_homologation")}</SelectItem>
                  <SelectItem value="production">{t("env_production")}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">{t("help_environment")}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy || !privatePem.trim()} onClick={() => void saveKey()}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {t("btn_save_key")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy || !keyOk}
              onClick={() => void requestSeries()}
            >
              {t("btn_request_series")}
            </Button>
          </div>
          {!keyOk && (
            <p className="text-xs text-muted-foreground">{t("series_requires_key")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

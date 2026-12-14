import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, ShoppingCart, ArrowLeft } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { PosCheckoutPanel } from "@/components/finance/PosCheckoutPanel";
import {
  RecoverChargeDialog,
  type RecoverChargeOrigem,
} from "@/components/finance/RecoverChargeDialog";
import {
  PagamentosFinanceHub,
  type PagamentosFinancePageMode,
} from "@/pages/Pagamentos";

const ORIGEM_OPTIONS = [
  { value: "propinas", label: "Propinas", mode: "tuition" as const },
  { value: "matriculas", label: "Matrículas", mode: "enrollmentCharges" as const },
  { value: "extracurriculares", label: "Extracurriculares", mode: "activityCharges" as const },
  { value: "transporte", label: "Transporte", mode: "transportCharges" as const },
  { value: "refeicoes", label: "Refeições", mode: "mealCharges" as const },
  { value: "eventos", label: "Eventos", mode: "eventCharges" as const },
] as const;

type OrigemValue = (typeof ORIGEM_OPTIONS)[number]["value"];

function parseOrigem(raw: string | null): OrigemValue {
  const hit = ORIGEM_OPTIONS.find((o) => o.value === raw);
  return hit?.value ?? "propinas";
}

function modeForOrigem(origem: OrigemValue): PagamentosFinancePageMode {
  const hit = ORIGEM_OPTIONS.find((o) => o.value === origem);
  return hit?.mode ?? "tuition";
}

type CobrancasView = "lista" | "balcao";

function parseView(raw: string | null): CobrancasView {
  return raw === "balcao" ? "balcao" : "lista";
}

export default function FinanceiroCobrancas() {
  const [searchParams, setSearchParams] = useSearchParams();
  const origem = parseOrigem(searchParams.get("origem"));
  const view = parseView(searchParams.get("view"));
  const financePage = modeForOrigem(origem);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const origemLabel = useMemo(
    () => ORIGEM_OPTIONS.find((o) => o.value === origem)?.label ?? "Propinas",
    [origem],
  );

  const setView = (next: CobrancasView) => {
    const params = new URLSearchParams(searchParams);
    if (next === "lista") params.delete("view");
    else params.set("view", next);
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Financeiro</h1>
            <p className="text-sm text-muted-foreground">
              {view === "balcao"
                ? "Balcão: pague várias cobranças do mesmo encarregado de uma vez."
                : `Lista de ${origemLabel.toLowerCase()} por pagar ou já validadas.`}
            </p>
          </div>
          {view === "lista" ? (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <Select
                value={origem}
                onValueChange={(v) => {
                  const next = parseOrigem(v);
                  const params = new URLSearchParams(searchParams);
                  if (next === "propinas") params.delete("origem");
                  else params.set("origem", next);
                  setSearchParams(params, { replace: true });
                }}
              >
                <SelectTrigger className="w-full sm:w-[200px]">
                  <SelectValue placeholder="Tipo" />
                </SelectTrigger>
                <SelectContent>
                  {ORIGEM_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" className="gap-1.5" onClick={() => setRecoverOpen(true)}>
                <Plus className="h-4 w-4" />
                Recuperar
              </Button>
              <Button type="button" className="gap-1.5" onClick={() => setView("balcao")}>
                <ShoppingCart className="h-4 w-4" />
                Balcão
              </Button>
            </div>
          ) : (
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => setView("lista")}>
              <ArrowLeft className="h-4 w-4" />
              Voltar à lista
            </Button>
          )}
        </div>
        <FinanceiroSubnav />
      </div>

      {view === "balcao" ? (
        <PosCheckoutPanel />
      ) : (
        <PagamentosFinanceHub
          key={financePage}
          financePage={financePage}
          hidePageChrome
          reloadToken={reloadToken}
        />
      )}

      <RecoverChargeDialog
        open={recoverOpen}
        onOpenChange={setRecoverOpen}
        initialOrigem={origem as RecoverChargeOrigem}
        onRecovered={() => setReloadToken((n) => n + 1)}
      />
    </div>
  );
}

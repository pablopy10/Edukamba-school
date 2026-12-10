import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import {
  RecoverChargeDialog,
  type RecoverChargeOrigem,
} from "@/components/finance/RecoverChargeDialog";
import {
  PagamentosFinanceHub,
  type PagamentosFinancePageMode,
} from "@/pages/Pagamentos";

const ORIGEM_OPTIONS = [
  { value: "all", label: "Todas as origens", mode: "all" as const },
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
  return hit?.value ?? "all";
}

function modeForOrigem(origem: OrigemValue): PagamentosFinancePageMode {
  const hit = ORIGEM_OPTIONS.find((o) => o.value === origem);
  return hit?.mode ?? "all";
}

export default function FinanceiroCobrancas() {
  const [searchParams, setSearchParams] = useSearchParams();
  const origem = parseOrigem(searchParams.get("origem"));
  const financePage = modeForOrigem(origem);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const subtitle = useMemo(() => {
    if (origem === "all") {
      return "Lista unificada de cobranças. Filtre por origem para validar pagamentos e emitir documentos fiscais.";
    }
    const label = ORIGEM_OPTIONS.find((o) => o.value === origem)?.label ?? "Cobranças";
    return `Cobranças de ${label.toLowerCase()}. Valide pagamentos e emita documentos fiscais a partir daqui.`;
  }, [origem]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Cobranças</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => setRecoverOpen(true)}>
              <Plus className="h-4 w-4" />
              Recuperar cobrança
            </Button>
            <Select
              value={origem}
              onValueChange={(v) => {
                const next = parseOrigem(v);
                const params = new URLSearchParams(searchParams);
                if (next === "all") params.delete("origem");
                else params.set("origem", next);
                setSearchParams(params, { replace: true });
              }}
            >
              <SelectTrigger className="w-full sm:w-[240px]">
                <SelectValue placeholder="Origem" />
              </SelectTrigger>
              <SelectContent>
                {ORIGEM_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <FinanceiroSubnav />
      </div>

      <PagamentosFinanceHub financePage={financePage} hidePageChrome reloadToken={reloadToken} />

      <RecoverChargeDialog
        open={recoverOpen}
        onOpenChange={setRecoverOpen}
        initialOrigem={origem === "all" ? "propinas" : (origem as RecoverChargeOrigem)}
        onRecovered={() => setReloadToken((n) => n + 1)}
      />
    </div>
  );
}

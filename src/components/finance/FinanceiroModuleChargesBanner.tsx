import { Link } from "react-router-dom";
import { ArrowRight, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PagamentosFinancePageMode } from "@/pages/Pagamentos";

const ORIGEM_BY_MODE: Record<Exclude<PagamentosFinancePageMode, "all">, string> = {
  tuition: "propinas",
  enrollmentCharges: "matriculas",
  activityCharges: "extracurriculares",
  transportCharges: "transporte",
  mealCharges: "refeicoes",
  eventCharges: "eventos",
};

export function FinanceiroModuleChargesBanner({
  financePage,
}: {
  financePage: Exclude<PagamentosFinancePageMode, "all">;
}) {
  const origem = ORIGEM_BY_MODE[financePage];
  const to = `/financeiro/cobrancas?origem=${origem}`;

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div>
          <p className="text-sm font-medium text-foreground">Hub Financeiro</p>
          <p className="text-xs text-muted-foreground">
            Gerir todas as cobranças, emitir e anular documentos fiscais (FT/NC) num só sítio.
          </p>
        </div>
      </div>
      <Button asChild size="sm" variant="outline" className="gap-2 shrink-0">
        <Link to={to}>
          Ver todas no Financeiro
          <ArrowRight className="h-4 w-4" />
        </Link>
      </Button>
    </div>
  );
}

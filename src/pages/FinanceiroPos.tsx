import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { PosCheckoutPanel } from "@/components/finance/PosCheckoutPanel";

export default function FinanceiroPos() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Balcão</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Pague várias cobranças do mesmo encarregado de uma vez.
          </p>
        </div>
        <FinanceiroSubnav />
      </div>

      <PosCheckoutPanel />
    </div>
  );
}

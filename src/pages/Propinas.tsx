import { Navigate } from "react-router-dom";
import { useUserRole } from "@/hooks/useUserRole";
import { useParentChildren } from "@/hooks/useParentChildren";
import { PagamentosFinanceHub } from "./Pagamentos";

export default function Propinas() {
  const { role, loading } = useUserRole();
  const { isParent, loading: parentLoading } = useParentChildren();

  if (loading || parentLoading) {
    return (
      <div className="flex h-[40vh] min-h-[12rem] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  // Staff usa o hub Financeiro unificado; encarregados ficam em Propinas.
  if (!isParent && role !== "PARENT") {
    return <Navigate to="/financeiro/cobrancas?origem=propinas" replace />;
  }

  return <PagamentosFinanceHub financePage="tuition" />;
}

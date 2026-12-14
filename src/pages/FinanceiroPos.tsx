import { Navigate } from "react-router-dom";

/** Rota legada — balcão integrado em Cobranças. */
export default function FinanceiroPos() {
  return <Navigate to="/financeiro/cobrancas?view=balcao" replace />;
}
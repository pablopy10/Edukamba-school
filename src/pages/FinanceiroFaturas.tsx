import { Navigate } from "react-router-dom";

/** Rota legada — compositor integrado em Documentos fiscais. */
export default function FinanceiroFaturas() {
  return <Navigate to="/financeiro/documentos?tab=emitir" replace />;
}
import { PagamentosFinanceHub } from "./Pagamentos";

/** Lista de propinas + regras de cobrança (staff e encarregados). */
export default function Propinas() {
  return <PagamentosFinanceHub financePage="tuition" />;
}

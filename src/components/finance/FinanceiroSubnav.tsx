import { NavLink, useLocation } from "react-router-dom";
import { useUserRole } from "@/hooks/useUserRole";
import { isNativeManagerPathAllowed, isNativeMobileApp, isNativeOpsManager } from "@/lib/nativeApp";
import { FileText, TrendingUp, Wallet, Landmark, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { useModules } from "@/context/ModulesContext";
import { useSchoolPermissionMatrix } from "@/hooks/useSchoolPermissionMatrix";
import type { PermissionModuleKey } from "@/lib/schoolPermissionModules";
import type { ModuleKey } from "@/context/ModulesContext";

const LINKS: {
  to: string;
  label: string;
  hint: string;
  icon: typeof Wallet;
  moduleKeys: ModuleKey[];
  match?: (pathname: string) => boolean;
}[] = [
  {
    to: "/financeiro/cobrancas",
    label: "Receber",
    hint: "Lista de cobranças",
    icon: Wallet,
    moduleKeys: ["cobrancas", "propinas"],
    match: (path) => path.startsWith("/financeiro/cobrancas"),
  },
  {
    to: "/financeiro/documentos",
    label: "Documentos",
    hint: "Faturas e recibos",
    icon: FileText,
    moduleKeys: ["documentos_fiscais"],
    match: (path) => path.startsWith("/financeiro/documentos") || path.startsWith("/financeiro/faturas"),
  },
  {
    to: "/financeiro/pos",
    label: "Balcão",
    hint: "Pagamento multi-cobrança",
    icon: ShoppingCart,
    moduleKeys: ["cobrancas", "propinas", "documentos_fiscais"],
    match: (path) => path.startsWith("/financeiro/pos"),
  },
  {
    to: "/financeiro/tesouraria",
    label: "Acordos",
    hint: "Pagamentos parcelados",
    icon: Landmark,
    moduleKeys: ["documentos_fiscais", "financas", "cobrancas"],
  },
  {
    to: "/financas",
    label: "Despesas",
    hint: "Gastos da escola",
    icon: TrendingUp,
    moduleKeys: ["financas"],
  },
];

export function FinanceiroSubnav() {
  const location = useLocation();
  const pathname = location.pathname;
  const { modules } = useModules();
  const { canReadModule } = useSchoolPermissionMatrix();
  const { role, loading: roleLoading } = useUserRole();
  const nativeDesk = isNativeMobileApp() && (roleLoading || isNativeOpsManager(role));

  const visible = LINKS.filter((link) => {
    if (nativeDesk && !isNativeManagerPathAllowed(link.to)) return false;
    return link.moduleKeys.some((k) => modules[k] && canReadModule(k as PermissionModuleKey));
  });

  if (visible.length === 0 || (nativeDesk && visible.length === 1)) return null;

  return (
    <nav
      className="flex gap-1 overflow-x-auto border-b border-border pb-px"
      aria-label="Áreas do Financeiro"
    >
      {visible.map(({ to, label, hint, icon: Icon, match }) => {
        const active = match ? match(pathname) : pathname === to || pathname.startsWith(`${to}/`);
        return (
          <NavLink
            key={to}
            to={to}
            end={to === "/financas"}
            title={hint}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </NavLink>
        );
      })}
    </nav>
  );
}

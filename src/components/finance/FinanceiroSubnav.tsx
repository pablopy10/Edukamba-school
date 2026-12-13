import { NavLink } from "react-router-dom";
import { useUserRole } from "@/hooks/useUserRole";
import { isNativeManagerPathAllowed, isNativeMobileApp, isNativeOpsManager } from "@/lib/nativeApp";
import { FileText, TrendingUp, Wallet, ShoppingCart, Landmark, PenLine } from "lucide-react";
import { cn } from "@/lib/utils";
import { useModules } from "@/context/ModulesContext";
import { useSchoolPermissionMatrix } from "@/hooks/useSchoolPermissionMatrix";
import type { PermissionModuleKey } from "@/lib/schoolPermissionModules";
import type { ModuleKey } from "@/context/ModulesContext";

const LINKS: {
  to: string;
  label: string;
  icon: typeof Wallet;
  moduleKeys: ModuleKey[];
  match?: (pathname: string) => boolean;
}[] = [
  {
    to: "/financeiro/cobrancas",
    label: "Cobranças",
    icon: Wallet,
    moduleKeys: ["cobrancas", "propinas"],
  },
  {
    to: "/financeiro/documentos",
    label: "Documentos fiscais",
    icon: FileText,
    moduleKeys: ["documentos_fiscais"],
  },
  {
    to: "/financeiro/faturas",
    label: "Faturas",
    icon: PenLine,
    moduleKeys: ["documentos_fiscais", "cobrancas"],
  },
  {
    to: "/financeiro/pos",
    label: "Balcão POS",
    icon: ShoppingCart,
    moduleKeys: ["documentos_fiscais", "cobrancas", "propinas"],
  },
  {
    to: "/financeiro/tesouraria",
    label: "Tesouraria",
    icon: Landmark,
    moduleKeys: ["documentos_fiscais", "financas", "cobrancas"],
  },
  {
    to: "/financas",
    label: "Finanças",
    icon: TrendingUp,
    moduleKeys: ["financas"],
  },
  {
    to: "/orcamentos",
    label: "Orçamentos",
    icon: FileText,
    moduleKeys: ["orcamentos"],
  },
];

export function FinanceiroSubnav() {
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
    <nav className="flex flex-wrap gap-2" aria-label="Navegação do hub Financeiro">
      {visible.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to !== "/financeiro/cobrancas"}
          className={({ isActive }) =>
            cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              isActive
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )
          }
        >
          <Icon className="h-4 w-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

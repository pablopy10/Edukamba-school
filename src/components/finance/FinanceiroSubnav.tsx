import { NavLink } from "react-router-dom";
import { FileText, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

const LINKS = [
  { to: "/financeiro/cobrancas", label: "Cobranças", icon: Wallet },
  { to: "/financeiro/documentos", label: "Documentos fiscais", icon: FileText },
] as const;

export function FinanceiroSubnav() {
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Navegação do hub Financeiro">
      {LINKS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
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

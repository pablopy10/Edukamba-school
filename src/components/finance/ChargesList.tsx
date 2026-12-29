import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreditNoteAmountDisplay } from "@/components/fiscal/CreditNoteBadge";
import {
  Bell,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  MoreVertical,
  Upload,
} from "lucide-react";
import { cn } from "@/lib/utils";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

export type ChargeListStatus = "paid" | "pending_validation" | "rejected" | "overdue" | "pending" | "missing";

export type ChargeListMenuItem = {
  key: string;
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  destructive?: boolean;
  separatorBefore?: boolean;
  disabled?: boolean;
};

export type ChargeListPrimaryAction = {
  label: string;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** validate | eye | remind — registar pagamento fica no menu ⋮ */
  kind?: "validate" | "eye" | "remind" | "default";
};

export type ChargeListRow = {
  id: string;
  studentName: string;
  /** turma · mês · actividade, etc. */
  subtitle: string;
  dueDateLabel: string;
  amount: number;
  amountDueBase?: number;
  lateFeeAmount?: number;
  interestAmount?: number;
  status: ChargeListStatus;
  statusLabel: string;
  showCheckbox?: boolean;
  checkboxChecked?: boolean;
  checkboxDisabled?: boolean;
  onCheckboxChange?: (checked: boolean) => void;
  hasCreditNote?: boolean;
  creditNoteNumber?: string | null;
  creditedAmount?: number;
  creditStatus?: string | null;
  /** CTA principal (ex.: Validar comprovativo) — nunca «Registar pagamento» */
  primaryAction?: ChargeListPrimaryAction | null;
  /** coluna Fatura / emitir FT */
  invoiceSlot?: ReactNode;
  menuItems: ChargeListMenuItem[];
  /** Encarregado: o card/linha abre os detalhes. */
  onOpen?: () => void;
};

export type ChargesListLabels = {
  student: string;
  due: string;
  value: string;
  status: string;
  invoice: string;
  actions: string;
  selectAllAria?: string;
};

type ChargesListProps = {
  rows: ChargeListRow[];
  labels: ChargesListLabels;
  showBulkColumn: boolean;
  bulkAllChecked?: boolean;
  bulkDisabled?: boolean;
  onBulkToggleAll?: (checked: boolean) => void;
  footer?: ReactNode;
  /** Encarregado: sem menu de 3 pontos; o toque abre os detalhes. */
  hideActionsMenu?: boolean;
};

function StatusBadge({ status, label }: { status: ChargeListStatus; label: string }) {
  if (status === "paid") {
    return (
      <Badge className="bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green">{label}</Badge>
    );
  }
  if (status === "pending_validation") {
    return (
      <Badge className="bg-pastel-blue text-pastel-blue-foreground hover:bg-pastel-blue">{label}</Badge>
    );
  }
  if (status === "rejected") {
    return (
      <Badge variant="outline" className="border-destructive text-destructive">
        {label}
      </Badge>
    );
  }
  if (status === "overdue") {
    return <Badge variant="destructive">{label}</Badge>;
  }
  if (status === "missing") {
    return (
      <Badge className="bg-pastel-pink/80 text-pastel-pink-foreground hover:bg-pastel-pink/80">{label}</Badge>
    );
  }
  return <Badge variant="secondary">{label}</Badge>;
}

function PrimaryIcon({ kind }: { kind?: ChargeListPrimaryAction["kind"] }) {
  if (kind === "validate") return <CheckCircle2 className="h-3.5 w-3.5" />;
  if (kind === "eye") return <Eye className="h-3.5 w-3.5" />;
  if (kind === "remind") return <Bell className="h-3.5 w-3.5" />;
  return null;
}

function AmountCell({ row }: { row: ChargeListRow }) {
  const late = Number(row.lateFeeAmount) || 0;
  const interest = Number(row.interestAmount) || 0;
  return (
    <div className="text-right">
      <CreditNoteAmountDisplay
        originalAmount={row.amount}
        hasCreditNote={row.hasCreditNote}
        creditNoteNumber={row.creditNoteNumber}
        creditedAmount={row.creditedAmount}
        creditStatus={row.creditStatus}
      />
      {(late > 0 || interest > 0) && (
        <div className="mt-0.5 text-[11px] text-muted-foreground">
          {fmtAOA(Number(row.amountDueBase) || 0)}
          {late > 0 ? ` + multa ${fmtAOA(late)}` : ""}
          {interest > 0 ? ` + juros ${fmtAOA(interest)}` : ""}
        </div>
      )}
    </div>
  );
}

function RowMenu({ items, ariaLabel }: { items: ChargeListMenuItem[]; ariaLabel: string }) {
  if (!items.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="h-8 w-8 shrink-0 p-0" aria-label={ariaLabel}>
          <MoreVertical className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {items.map((item) => (
          <div key={item.key}>
            {item.separatorBefore ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              className={cn(
                "cursor-pointer gap-2",
                item.destructive && "text-destructive focus:text-destructive",
              )}
              disabled={item.disabled}
              onClick={item.onClick}
            >
              {item.icon}
              {item.label}
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PrimaryButton({ action }: { action: ChargeListPrimaryAction }) {
  const isValidate = action.kind === "validate";
  return (
    <Button
      size="sm"
      variant={isValidate ? "default" : "outline"}
      className={cn(
        "h-8 gap-1.5 shrink-0",
        isValidate && "bg-pastel-green text-pastel-green-foreground hover:bg-pastel-green/80",
      )}
      disabled={action.disabled || action.loading}
      onClick={action.onClick}
    >
      {action.loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PrimaryIcon kind={action.kind} />}
      <span className="max-w-[9rem] truncate">{action.label}</span>
    </Button>
  );
}

function ActionsCluster({
  row,
  menuAria,
  hideActionsMenu,
}: {
  row: ChargeListRow;
  menuAria: string;
  hideActionsMenu?: boolean;
}) {
  if (hideActionsMenu) {
    if (!row.primaryAction) return null;
    return (
      <div className="flex items-center justify-end gap-1.5">
        <PrimaryButton action={row.primaryAction} />
      </div>
    );
  }
  return (
    <div className="flex items-center justify-end gap-1.5">
      {row.primaryAction ? <PrimaryButton action={row.primaryAction} /> : null}
      <RowMenu items={row.menuItems} ariaLabel={menuAria} />
    </div>
  );
}

function stopRowOpen(event: MouseEvent | KeyboardEvent) {
  event.stopPropagation();
}

function openRowFromKeyboard(event: KeyboardEvent, onOpen?: () => void) {
  if (!onOpen) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    onOpen();
  }
}

export function ChargesList({
  rows,
  labels,
  showBulkColumn,
  bulkAllChecked,
  bulkDisabled,
  onBulkToggleAll,
  footer,
  hideActionsMenu = false,
}: ChargesListProps) {
  return (
    <div>
      {/* Mobile cards */}
      <div className="flex flex-col gap-2 md:hidden">
        {rows.map((row) => {
          const canOpen = Boolean(row.onOpen);
          return (
          <div
            key={row.id}
            className={cn(
              "rounded-xl border bg-background px-3 py-3 shadow-soft",
              canOpen && "cursor-pointer transition-colors hover:bg-muted/30 active:bg-muted/40",
            )}
            role={canOpen ? "button" : undefined}
            tabIndex={canOpen ? 0 : undefined}
            onClick={canOpen ? row.onOpen : undefined}
            onKeyDown={canOpen ? (event) => openRowFromKeyboard(event, row.onOpen) : undefined}
          >
            <div className="flex items-start gap-2">
              {showBulkColumn && row.showCheckbox ? (
                <div onClick={stopRowOpen} onKeyDown={stopRowOpen}>
                  <Checkbox
                    className="mt-1"
                    disabled={row.checkboxDisabled}
                    checked={row.checkboxChecked}
                    onCheckedChange={(v) => row.onCheckboxChange?.(v === true)}
                  />
                </div>
              ) : showBulkColumn ? (
                <span className="w-4" />
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{row.studentName}</p>
                    {row.subtitle ? (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.subtitle}</p>
                    ) : null}
                  </div>
                  <StatusBadge status={row.status} label={row.statusLabel} />
                </div>
                <div className="mt-2 flex items-end justify-between gap-2">
                  <div className="text-xs text-muted-foreground">
                    <span className="block">{row.dueDateLabel}</span>
                  </div>
                  <AmountCell row={row} />
                </div>
                {row.invoiceSlot ? (
                  <div
                    className="mt-2 flex justify-end"
                    onClick={hideActionsMenu ? undefined : stopRowOpen}
                    onKeyDown={hideActionsMenu ? undefined : stopRowOpen}
                  >
                    {row.invoiceSlot}
                  </div>
                ) : null}
                {!hideActionsMenu || row.primaryAction ? (
                  <div
                    className="mt-3"
                    onClick={hideActionsMenu ? stopRowOpen : undefined}
                    onKeyDown={hideActionsMenu ? stopRowOpen : undefined}
                  >
                    <ActionsCluster row={row} menuAria={labels.actions} hideActionsMenu={hideActionsMenu} />
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          );
        })}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              {showBulkColumn && (
                <th className="w-10 px-2 py-2 align-middle">
                  <Checkbox
                    disabled={bulkDisabled}
                    checked={bulkAllChecked}
                    onCheckedChange={(v) => onBulkToggleAll?.(v === true)}
                    aria-label={labels.selectAllAria}
                  />
                </th>
              )}
              <th className="px-2 py-2">{labels.student}</th>
              <th className="px-2 py-2 whitespace-nowrap">{labels.due}</th>
              <th className="px-2 py-2 text-right">{labels.value}</th>
              <th className="px-2 py-2">{labels.status}</th>
              <th className="min-w-[100px] px-2 py-2 text-center">{labels.invoice}</th>
              {!hideActionsMenu ? <th className="px-2 py-2 text-right">{labels.actions}</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const canOpen = Boolean(row.onOpen);
              return (
              <tr
                key={row.id}
                className={cn("border-b hover:bg-muted/30", canOpen && "cursor-pointer")}
                role={canOpen ? "button" : undefined}
                tabIndex={canOpen ? 0 : undefined}
                onClick={canOpen ? row.onOpen : undefined}
                onKeyDown={canOpen ? (event) => openRowFromKeyboard(event, row.onOpen) : undefined}
              >
                {showBulkColumn && (
                  <td className="w-10 px-2 py-2.5 align-middle" onClick={stopRowOpen} onKeyDown={stopRowOpen}>
                    {row.showCheckbox ? (
                      <Checkbox
                        disabled={row.checkboxDisabled}
                        checked={row.checkboxChecked}
                        onCheckedChange={(v) => row.onCheckboxChange?.(v === true)}
                      />
                    ) : null}
                  </td>
                )}
                <td className="px-2 py-2.5">
                  <p className="font-medium leading-snug">{row.studentName}</p>
                  {row.subtitle ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">{row.subtitle}</p>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-2 py-2.5 text-muted-foreground">{row.dueDateLabel}</td>
                <td className="px-2 py-2.5">
                  <AmountCell row={row} />
                </td>
                <td className="px-2 py-2.5">
                  <StatusBadge status={row.status} label={row.statusLabel} />
                </td>
                <td
                  className="px-2 py-2.5 align-middle text-center"
                  onClick={hideActionsMenu ? undefined : stopRowOpen}
                  onKeyDown={hideActionsMenu ? undefined : stopRowOpen}
                >
                  {row.invoiceSlot ?? <span className="text-muted-foreground">—</span>}
                </td>
                {!hideActionsMenu ? (
                  <td className="px-2 py-2.5 text-right">
                    <ActionsCluster row={row} menuAria={labels.actions} />
                  </td>
                ) : null}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {footer}
    </div>
  );
}

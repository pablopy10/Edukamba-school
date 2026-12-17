import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const fmtKz = (n: number) =>
  `${new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 2 }).format(n || 0)} Kz`;

export type ApplyStudentCreditDialogProps = {
  open: boolean;
  availableCredit: number;
  /** Total da cobrança (base + multa + juros) */
  chargeAmount: number;
  /** Multa incluída no total (opcional, para detalhe) */
  lateFeeAmount?: number | null;
  studentName?: string | null;
  busy?: boolean;
  onApply: (amount: number) => void;
  onSkip: () => void;
  onDismiss?: () => void;
};

/**
 * Overlay próprio (não Radix Dialog) para funcionar por cima de outros diálogos
 * (registar pagamento, alterar estado, etc.) sem fechar sozinho.
 */
export function ApplyStudentCreditDialog({
  open,
  availableCredit,
  chargeAmount,
  lateFeeAmount,
  studentName,
  busy,
  onApply,
  onSkip,
  onDismiss,
}: ApplyStudentCreditDialogProps) {
  const maxApply = Math.max(0, Math.min(availableCredit, chargeAmount));
  const [amountInput, setAmountInput] = useState(String(maxApply));

  useEffect(() => {
    if (open) {
      setAmountInput(String(Math.max(0, Math.min(availableCredit, chargeAmount))));
    }
  }, [open, availableCredit, chargeAmount]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        if (onDismiss) onDismiss();
        else onSkip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onDismiss, onSkip]);

  if (!open || typeof document === "undefined") return null;

  const parsed = (() => {
    const p = parseFloat(String(amountInput).replace(/\./g, "").replace(",", "."));
    return Number.isFinite(p) ? p : NaN;
  })();
  const amount = Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, maxApply)) : 0;
  const netDue = Math.max(0, Math.round((chargeAmount - amount) * 100) / 100);
  const invalid = !(amount > 0) || amount > maxApply + 0.01;

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <button
        type="button"
        className="absolute inset-0 bg-black/60"
        aria-label="Fechar"
        disabled={busy}
        onClick={() => {
          if (busy) return;
          if (onDismiss) onDismiss();
          else onSkip();
        }}
      />
      <div className="relative z-[201] w-full max-w-md rounded-lg border bg-background p-6 shadow-lg">
        <div className="space-y-1.5 pb-4">
          <h2 className="text-lg font-semibold leading-none tracking-tight">O aluno tem crédito</h2>
          <p className="text-sm text-muted-foreground">
            {studentName ? (
              <>
                <span className="font-medium text-foreground">{studentName}</span> tem crédito disponível que
                pode abater nesta cobrança.
              </>
            ) : (
              <>Há crédito disponível que pode abater nesta cobrança.</>
            )}
          </p>
        </div>

        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/40 p-3">
            <div>
              <span className="block text-xs text-muted-foreground">Crédito disponível</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">{fmtKz(availableCredit)}</span>
            </div>
            <div>
              <span className="block text-xs text-muted-foreground">Total da cobrança</span>
              <span className="font-semibold">{fmtKz(chargeAmount)}</span>
              {Number(lateFeeAmount) > 0 && (
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Inclui multa de {fmtKz(Number(lateFeeAmount))}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="credit-apply-amount">Valor a abater</Label>
            <Input
              id="credit-apply-amount"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              disabled={busy}
              className="font-mono"
              autoFocus
            />
            <p className="text-xs text-muted-foreground">
              A pagar após abate: <strong className="text-foreground">{fmtKz(netDue)}</strong>
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onSkip}>
            Continuar sem abater
          </Button>
          <Button type="button" disabled={busy || invalid} onClick={() => onApply(amount)}>
            Aplicar e continuar
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

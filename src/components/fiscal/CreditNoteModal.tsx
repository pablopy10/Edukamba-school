import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Receipt } from "lucide-react";
import {
  CREDIT_NOTE_REASON_CODES,
  CREDIT_NOTE_REASON_LABELS_PT,
  type CreditNoteReasonCode,
  resolveCreditNoteReasonText,
} from "@/lib/fiscal/creditNoteReasons";
import {
  CreditNoteService,
  type CreditNoteDisposition,
  type IssueCreditNoteResult,
} from "@/lib/fiscal/services/creditNoteService";
import { downloadCreditNotePdfById, openCreditNotePdfInNewTabById } from "@/lib/fiscal/downloadCreditNotePdf";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";

const fmtKz = (n: number): string => {
  const formatted = new Intl.NumberFormat("pt-PT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n || 0);
  return `${formatted} Kz`;
};

export interface InvoiceItemOption {
  description: string;
  amount: number;
  quantity?: number;
  ivaPct?: number;
}

export interface CreditNoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoiceId: string;
  documentNumber: string;
  grossTotal: number;
  alreadyCredited?: number;
  items?: InvoiceItemOption[];
  onSuccess?: (result: IssueCreditNoteResult) => void;
}

export const CreditNoteModal: React.FC<CreditNoteModalProps> = ({
  isOpen,
  onClose,
  invoiceId,
  documentNumber,
  grossTotal,
  alreadyCredited = 0,
  items = [],
  onSuccess,
}) => {
  const [loading, setLoading] = useState(false);
  const { step, goTo, goNext, goBack } = useDialogSteps(isOpen);
  const stepCount = 3;
  const [creditMode, setCreditMode] = useState<"full" | "partial">("full");
  const [reasonCode, setReasonCode] = useState<CreditNoteReasonCode>("value_error");
  const [customReason, setCustomReason] = useState("");
  const [partialAmountInput, setPartialAmountInput] = useState("");
  const [selectedItemIndex, setSelectedItemIndex] = useState<number | null>(null);
  const [confirmIrreversible, setConfirmIrreversible] = useState(false);
  const [disposition, setDisposition] = useState<CreditNoteDisposition>("student_credit");
  const [refundMethod, setRefundMethod] = useState("NUMERARIO");

  const remainingBalance = Math.max(0, grossTotal - alreadyCredited);

  useEffect(() => {
    if (isOpen) {
      setCreditMode("full");
      setReasonCode("value_error");
      setCustomReason("");
      setPartialAmountInput("");
      setSelectedItemIndex(null);
      setConfirmIrreversible(false);
      setDisposition("student_credit");
      setRefundMethod("NUMERARIO");
    }
  }, [isOpen]);

  const currentCreditAmount = (() => {
    if (creditMode === "full") return remainingBalance;
    const p = parseFloat(partialAmountInput.replace(/\./g, "").replace(",", "."));
    return isNaN(p) || p <= 0 ? 0 : p;
  })();

  const isOvercredit = currentCreditAmount > remainingBalance + 0.01;

  const validateStep = (from: number) => {
    if (from === 1 && (currentCreditAmount <= 0 || isOvercredit)) {
      toast({
        title: "Valor inválido",
        description: isOvercredit
          ? `Máximo disponível: ${fmtKz(remainingBalance)}.`
          : "Indique um valor válido para a nota de crédito.",
        variant: "destructive",
      });
      return false;
    }
    if (from === 2) {
      try {
        const resolvedReason = resolveCreditNoteReasonText(reasonCode, customReason);
        if (resolvedReason.length < 6) {
          toast({
            title: "Motivo muito curto",
            description: "O motivo deve ter pelo menos 6 caracteres.",
            variant: "destructive",
          });
          return false;
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        toast({ title: "Motivo obrigatório", description: msg, variant: "destructive" });
        return false;
      }
    }
    if (from === 3 && !confirmIrreversible) {
      toast({ title: "Confirme a emissão", description: "Marque a confirmação antes de emitir.", variant: "destructive" });
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!validateStep(1) || !validateStep(2) || !validateStep(3)) return;
    let resolvedReason = "";
    try {
      resolvedReason = resolveCreditNoteReasonText(reasonCode, customReason);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: "Motivo obrigatório", description: msg, variant: "destructive" });
      return;
    }

    if (resolvedReason.length < 6) {
      toast({
        title: "Motivo muito curto",
        description: "O motivo deve ter pelo menos 6 caracteres.",
        variant: "destructive",
      });
      return;
    }

    if (currentCreditAmount <= 0) {
      toast({
        title: "Valor inválido",
        description: "Indique um valor válido para a nota de crédito.",
        variant: "destructive",
      });
      return;
    }

    if (isOvercredit) {
      toast({
        title: "Valor excessivo",
        description: `Máximo disponível: ${fmtKz(remainingBalance)}.`,
        variant: "destructive",
      });
      return;
    }

    if (!confirmIrreversible) {
      toast({
        title: "Confirmação necessária",
        description: "Confirme que pretende emitir a nota de crédito.",
        variant: "destructive",
      });
      return;
    }

    setLoading(true);
    try {
      const partialAmount = creditMode === "partial" ? currentCreditAmount : undefined;
      const selectedItemDesc =
        selectedItemIndex !== null && items[selectedItemIndex]
          ? `${items[selectedItemIndex].description}:${items[selectedItemIndex].amount}:${items[selectedItemIndex].ivaPct ?? 0}`
          : undefined;

      const res = await CreditNoteService.issueCreditNote({
        originalInvoiceId: invoiceId,
        reason: resolvedReason,
        partialAmount,
        selectedItemDesc,
        disposition,
        refundMethod: disposition === "refund" ? refundMethod : null,
      });

      if (!res.ok) {
        toast({
          title: "Erro ao emitir Nota de Crédito",
          description: res.message || "Não foi possível emitir o documento.",
          variant: "destructive",
        });
        return;
      }

      const destMsg =
        disposition === "student_credit"
          ? "Crédito na conta do aluno."
          : res.reDocumentNumber
            ? `Reembolso · RE ${res.reDocumentNumber}.`
            : "Reembolso registado.";
      toast({
        title: "Nota de crédito emitida",
        description: `${res.documentNumber ?? "NC"} · ${documentNumber}. ${destMsg}`,
      });

      onClose();
      onSuccess?.(res);

      if (res.creditNoteId) {
        try {
          await openCreditNotePdfInNewTabById(res.creditNoteId);
        } catch {
          try {
            await downloadCreditNotePdfById(res.creditNoteId);
          } catch {
            // ignore
          }
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast({ title: "Falha na emissão", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(v) => !loading && !v && onClose()}>
      <DialogContent className="flex max-h-[min(90dvh,44rem)] max-w-md flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Receipt className="h-4 w-4 text-amber-600" />
            Nota de crédito
          </DialogTitle>
          <DialogDescription>
            Anular ou corrigir <span className="font-medium text-foreground">{documentNumber}</span>
            {alreadyCredited > 0
              ? ` · disponível ${fmtKz(remainingBalance)} de ${fmtKz(grossTotal)}`
              : ` · ${fmtKz(grossTotal)}`}
            .
          </DialogDescription>
        </DialogHeader>

        <DialogStepNav
          current={step}
          onSelect={(target) => goTo(target, validateStep)}
          steps={[
            { label: "Valor", hint: "Quanto anular nesta fatura." },
            { label: "Motivo", hint: "Motivo e destino do valor." },
            { label: "Confirmar", hint: "Reveja e confirme a emissão." },
          ]}
        />
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto py-1 pr-1">
          {step === 1 && (
          <div className="space-y-2">
            <Label className="text-sm font-medium">Valor a anular</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading || remainingBalance <= 0}
                onClick={() => {
                  setCreditMode("full");
                  setPartialAmountInput("");
                  setSelectedItemIndex(null);
                }}
                className={cn(
                  "rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                  creditMode === "full"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border hover:bg-muted/50",
                )}
              >
                <span className="block font-medium">Tudo</span>
                <span className="text-xs text-muted-foreground">{fmtKz(remainingBalance)}</span>
              </button>
              <button
                type="button"
                disabled={loading || remainingBalance <= 0}
                onClick={() => setCreditMode("partial")}
                className={cn(
                  "rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                  creditMode === "partial"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border hover:bg-muted/50",
                )}
              >
                <span className="block font-medium">Parte</span>
                <span className="text-xs text-muted-foreground">Indicar valor</span>
              </button>
            </div>
            {creditMode === "partial" && (
              <div className="space-y-1.5 pt-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  placeholder={`Máx. ${fmtKz(remainingBalance)}`}
                  value={partialAmountInput}
                  onChange={(e) => setPartialAmountInput(e.target.value)}
                  disabled={loading}
                  className="font-mono"
                />
                {isOvercredit && (
                  <p className="text-xs text-destructive">Excede o disponível ({fmtKz(remainingBalance)}).</p>
                )}
              </div>
            )}
          </div>
          )}

          {step === 2 && (
          <>
          <div className="space-y-2">
            <Label className="text-sm font-medium">Motivo</Label>
            <Select
              value={reasonCode}
              onValueChange={(v) => setReasonCode(v as CreditNoteReasonCode)}
              disabled={loading}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CREDIT_NOTE_REASON_CODES.map((code) => (
                  <SelectItem key={code} value={code}>
                    {CREDIT_NOTE_REASON_LABELS_PT[code]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {reasonCode === "other" && (
              <Textarea
                placeholder="Descreva o motivo (mín. 6 caracteres)"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                rows={2}
                disabled={loading}
              />
            )}
          </div>

          {/* 3. Destino */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">O que fazer com o valor?</Label>
            <div className="space-y-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => setDisposition("student_credit")}
                className={cn(
                  "flex w-full flex-col rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                  disposition === "student_credit"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border hover:bg-muted/50",
                )}
              >
                <span className="font-medium">Crédito do aluno</span>
                <span className="text-xs text-muted-foreground">Abate nas próximas propinas</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => setDisposition("refund")}
                className={cn(
                  "flex w-full flex-col rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                  disposition === "refund"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border hover:bg-muted/50",
                )}
              >
                <span className="font-medium">Reembolsar encarregado</span>
                <span className="text-xs text-muted-foreground">Devolução em dinheiro ou transferência</span>
              </button>
            </div>
            {disposition === "refund" && (
              <Select value={refundMethod} onValueChange={setRefundMethod} disabled={loading}>
                <SelectTrigger>
                  <SelectValue placeholder="Método de reembolso" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NUMERARIO">Numerário</SelectItem>
                  <SelectItem value="TRANSFERENCIA">Transferência</SelectItem>
                  <SelectItem value="TPA">TPA / Multicaixa</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>
          </>
          )}

          {step === 3 && (
          <label className="flex items-start gap-2 text-xs text-muted-foreground">
            <Checkbox
              id="confirm-credit"
              checked={confirmIrreversible}
              onCheckedChange={(v) => setConfirmIrreversible(v === true)}
              disabled={loading}
              className="mt-0.5"
            />
            <span>
              Confirmo a emissão de <strong className="text-foreground">{fmtKz(currentCreditAmount)}</strong>. Este
              documento fiscal não pode ser anulado.
            </span>
          </label>
          )}
        </div>

        <DialogStepFooter
          step={step}
          stepCount={stepCount}
          loading={loading}
          onCancel={onClose}
          onBack={goBack}
          onContinue={() => (step === stepCount ? void handleSubmit() : goNext(stepCount, validateStep))}
          cancelLabel="Cancelar"
          backLabel="Voltar"
          continueLabel="Continuar"
          submitLabel={`Emitir ${fmtKz(currentCreditAmount)}`}
          savingLabel="A emitir..."
        />
      </DialogContent>
    </Dialog>
  );
};

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type DialogStepMeta = {
  label: string;
  hint?: string;
};

export function DialogStepNav({
  steps,
  current,
  onSelect,
}: {
  steps: DialogStepMeta[];
  current: number;
  onSelect: (step: number) => void;
}) {
  const hint = steps[current - 1]?.hint;
  const columns = steps.length === 2 ? "grid-cols-2" : steps.length >= 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3";

  return (
    <div className="space-y-2">
      <div className={cn("grid gap-2", columns)}>
        {steps.map((item, index) => {
          const n = index + 1;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onSelect(n)}
              className={cn(
                "rounded-xl border px-2 py-2 text-center transition-colors",
                current === n
                  ? "border-primary bg-primary/10 text-foreground"
                  : n < current
                    ? "border-border bg-muted/40 text-foreground"
                    : "border-border text-muted-foreground",
              )}
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wide">
                {n}. {item.label}
              </span>
            </button>
          );
        })}
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function DialogStepFooter({
  step,
  stepCount,
  loading,
  onCancel,
  onBack,
  onContinue,
  cancelLabel,
  backLabel,
  continueLabel,
  submitLabel,
  savingLabel,
}: {
  step: number;
  stepCount: number;
  loading?: boolean;
  onCancel: () => void;
  onBack: () => void;
  onContinue: () => void;
  cancelLabel: string;
  backLabel: string;
  continueLabel: string;
  submitLabel: string;
  savingLabel?: string;
}) {
  const last = step >= stepCount;
  return (
    <DialogFooter className="mt-auto shrink-0 gap-1 sm:justify-between">
      <Button type="button" variant="ghost" className="w-full sm:w-auto" onClick={step === 1 ? onCancel : onBack} disabled={loading}>
        {step === 1 ? cancelLabel : backLabel}
      </Button>
      {last ? (
        <Button type="button" className="w-full sm:w-auto" onClick={onContinue} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {loading && savingLabel ? savingLabel : submitLabel}
        </Button>
      ) : (
        <Button type="button" className="w-full sm:w-auto" onClick={onContinue} disabled={loading}>
          {continueLabel}
        </Button>
      )}
    </DialogFooter>
  );
}

import { useEffect, useState } from "react";

export function useDialogSteps(open: boolean) {
  const [step, setStep] = useState(1);

  useEffect(() => {
    if (open) setStep(1);
  }, [open]);

  const goTo = (target: number, validate?: (from: number) => boolean) => {
    if (target === step) return;
    if (target < step) {
      setStep(target);
      return;
    }
    if (validate) {
      for (let from = step; from < target; from += 1) {
        if (!validate(from)) return;
      }
    }
    setStep(target);
  };

  const goNext = (stepCount: number, validate?: (from: number) => boolean) => {
    if (validate && !validate(step)) return;
    setStep((current) => Math.min(stepCount, current + 1));
  };

  const goBack = () => setStep((current) => Math.max(1, current - 1));

  return { step, setStep, goTo, goNext, goBack };
}

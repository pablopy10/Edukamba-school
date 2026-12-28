import { useLayoutEffect, useState } from "react";
import type { ClassValue } from "clsx";
import { isMobileAppExperience } from "@/lib/nativeApp";
import {
  nativeDialogClassName,
  nativeDialogForcesFullScreen,
  nativeDialogIntrinsicHeight,
  nativeDialogModeForHeight,
  type NativeDialogMode,
} from "@/lib/nativeDialogPresentation";

export function useNativeDialogPresentation(className?: ClassValue): {
  native: boolean;
  mode: NativeDialogMode;
  setContentNode: (node: HTMLElement | null) => void;
} {
  const native = isMobileAppExperience();
  const classNameKey = nativeDialogClassName(className);
  const forceFull = native && nativeDialogForcesFullScreen(classNameKey);
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [mode, setMode] = useState<NativeDialogMode>(forceFull ? "full" : "sheet");

  useLayoutEffect(() => {
    if (!native) return;
    if (forceFull) {
      setMode("full");
      return;
    }
    if (!node) return;

    const measure = () => {
      const next = nativeDialogModeForHeight(
        nativeDialogIntrinsicHeight(node),
        window.innerHeight,
      );
      setMode((prev) => (prev === next ? prev : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    const body = Array.from(node.children).find(
      (child): child is HTMLElement => child instanceof HTMLElement && child.dataset.dialogBody != null,
    );
    const blocks = body ? [node, body] : [node];
    for (const block of blocks) {
      observer.observe(block);
      for (const child of Array.from(block.children)) {
        if (child instanceof HTMLElement) observer.observe(child);
      }
    }
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [native, forceFull, node, classNameKey]);

  return { native, mode: native ? mode : "sheet", setContentNode: setNode };
}

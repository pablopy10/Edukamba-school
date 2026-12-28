import { clsx, type ClassValue } from "clsx";

/** Altura a partir da qual o diálogo nativo passa a ecrã inteiro. */
export const NATIVE_DIALOG_FULLSCREEN_RATIO = 0.62;

export type NativeDialogMode = "sheet" | "full";

/** `className` do React pode ser string, lista ou valor condicional (`cn(...)`). */
export function nativeDialogClassName(className?: ClassValue): string {
  return clsx(className);
}

export function nativeDialogForcesFullScreen(className?: ClassValue): boolean {
  const value = nativeDialogClassName(className);
  if (!value) return false;
  return value.includes("h-[100dvh]") || value.includes("inset-0");
}

function dialogBlockHeight(child: HTMLElement): number {
  const style = window.getComputedStyle(child);
  const grows = (parseFloat(style.flexGrow) || 0) > 0;
  if ((child.dataset.dialogBody != null || grows) && child.children.length > 0) {
    const gap = parseFloat(style.rowGap || style.gap) || 0;
    const kids = Array.from(child.children).filter((node): node is HTMLElement => {
      return node instanceof HTMLElement && window.getComputedStyle(node).position !== "absolute";
    });
    if (kids.length > 0) {
      return kids.reduce((sum, kid, index) => sum + dialogBlockHeight(kid) + (index > 0 ? gap : 0), 0);
    }
  }
  return child.scrollHeight;
}

export function nativeDialogIntrinsicHeight(el: HTMLElement): number {
  const styles = window.getComputedStyle(el);
  const padding =
    (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
  const gap = parseFloat(styles.rowGap || styles.gap) || 0;
  const flow = Array.from(el.children).filter((child) => {
    if (!(child instanceof HTMLElement)) return false;
    return window.getComputedStyle(child).position !== "absolute";
  }) as HTMLElement[];

  const content = flow.reduce((sum, child, index) => {
    return sum + dialogBlockHeight(child) + (index > 0 ? gap : 0);
  }, 0);

  return Math.ceil(padding + content);
}

export function nativeDialogModeForHeight(
  contentHeight: number,
  viewportHeight: number,
  forceFull = false,
): NativeDialogMode {
  if (forceFull) return "full";
  if (viewportHeight <= 0) return "sheet";
  return contentHeight > viewportHeight * NATIVE_DIALOG_FULLSCREEN_RATIO ? "full" : "sheet";
}

export const NATIVE_DIALOG_SHEET_CLASSNAME =
  "!fixed !inset-x-0 !bottom-0 !left-0 !right-0 !top-auto !flex !h-auto !max-h-[88dvh] !w-full !min-w-0 !max-w-none !translate-x-0 !translate-y-0 !flex-col overflow-x-hidden overflow-y-auto rounded-none !rounded-t-[1.75rem] border-x-0 border-b-0 pb-[max(1.5rem,var(--sab-r))] shadow-[0_-12px_40px_rgba(15,23,42,0.18)] data-[state=closed]:!slide-out-to-bottom data-[state=open]:!slide-in-from-bottom data-[state=closed]:!zoom-out-100 data-[state=open]:!zoom-in-100 data-[state=closed]:!slide-out-to-left-0 data-[state=open]:!slide-in-from-left-0 data-[state=closed]:!slide-out-to-top-0 data-[state=open]:!slide-in-from-top-0";

export const NATIVE_DIALOG_FULL_CLASSNAME =
  "!fixed !inset-0 !left-0 !top-0 !flex !h-[100dvh] !max-h-[100dvh] !w-full !min-w-0 !max-w-none !translate-x-0 !translate-y-0 !flex-col !rounded-none overflow-hidden overflow-x-hidden pb-[max(0.75rem,var(--sab-r))] data-[state=closed]:!slide-out-to-bottom data-[state=open]:!slide-in-from-bottom data-[state=closed]:!zoom-out-100 data-[state=open]:!zoom-in-100 data-[state=closed]:!slide-out-to-left-0 data-[state=open]:!slide-in-from-left-0 data-[state=closed]:!slide-out-to-top-0 data-[state=open]:!slide-in-from-top-0 [&>button]:top-[max(1rem,var(--sat-r))]";

/** Pesquisa na app: fica no topo, acima do teclado, para o campo e o texto escrito continuarem visíveis. */
export const NATIVE_DIALOG_TOP_CLASSNAME =
  "!fixed !inset-x-0 !top-0 !bottom-auto !left-0 !right-0 !h-auto !max-h-[100dvh] !w-full !min-w-0 !max-w-none !translate-x-0 !translate-y-0 overflow-x-hidden overflow-y-auto rounded-none !rounded-b-[1.75rem] border-x-0 border-t-0 pt-[max(1rem,var(--sat-r))] pb-5 shadow-[0_12px_40px_rgba(15,23,42,0.18)] data-[state=closed]:!slide-out-to-top data-[state=open]:!slide-in-from-top data-[state=closed]:!zoom-out-100 data-[state=open]:!zoom-in-100 data-[state=closed]:!slide-out-to-left-0 data-[state=open]:!slide-in-from-left-0 data-[state=closed]:!slide-out-to-bottom-0 data-[state=open]:!slide-in-from-bottom-0 [&>button]:top-[max(1rem,var(--sat-r))]";

/** Conversa de chat: entra e sai pela direita, como um ecrã empilhado. */
export const NATIVE_DIALOG_PUSH_CLASSNAME =
  "!fixed !inset-0 !left-0 !top-0 !h-[100dvh] !max-h-[100dvh] !w-full !max-w-none !translate-x-0 !translate-y-0 !rounded-none duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] data-[state=closed]:!slide-out-to-right data-[state=open]:!slide-in-from-right data-[state=closed]:!zoom-out-100 data-[state=open]:!zoom-in-100 data-[state=closed]:!slide-out-to-bottom-0 data-[state=open]:!slide-in-from-bottom-0 data-[state=closed]:!slide-out-to-left-0 data-[state=open]:!slide-in-from-left-0 data-[state=closed]:!slide-out-to-top-0 data-[state=open]:!slide-in-from-top-0 motion-reduce:!animate-none [&>button]:hidden";

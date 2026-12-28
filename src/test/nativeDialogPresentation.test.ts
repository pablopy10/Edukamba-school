import { describe, expect, it } from "vitest";
import {
  NATIVE_DIALOG_FULL_CLASSNAME,
  NATIVE_DIALOG_PUSH_CLASSNAME,
  NATIVE_DIALOG_SHEET_CLASSNAME,
  NATIVE_DIALOG_TOP_CLASSNAME,
  nativeDialogForcesFullScreen,
  nativeDialogModeForHeight,
} from "@/lib/nativeDialogPresentation";

describe("nativeDialogPresentation", () => {
  it("keeps short dialogs as a slide-up card", () => {
    expect(nativeDialogModeForHeight(280, 800)).toBe("sheet");
  });

  it("expands tall dialogs to the full screen", () => {
    expect(nativeDialogModeForHeight(560, 800)).toBe("full");
  });

  it("honours dialogs that already request the full viewport", () => {
    expect(nativeDialogForcesFullScreen("fixed inset-0 h-[100dvh] max-w-none")).toBe(true);
    expect(nativeDialogModeForHeight(200, 800, true)).toBe("full");
    expect(nativeDialogForcesFullScreen("sm:max-w-md")).toBe(false);
  });

  it("accepts non-string className values from cn()", () => {
    expect(nativeDialogForcesFullScreen(["fixed", "inset-0", false])).toBe(true);
    expect(nativeDialogForcesFullScreen({ "sm:max-w-md": true, "inset-0": false })).toBe(false);
    expect(nativeDialogForcesFullScreen(undefined)).toBe(false);
  });

  it("pushes the chat conversation in from the right", () => {
    expect(nativeDialogForcesFullScreen(NATIVE_DIALOG_PUSH_CLASSNAME)).toBe(true);
    expect(NATIVE_DIALOG_PUSH_CLASSNAME).toContain("slide-in-from-right");
    expect(NATIVE_DIALOG_PUSH_CLASSNAME).toContain("slide-out-to-right");
  });

  it("lets native sheets and full dialogs shrink and scroll", () => {
    expect(NATIVE_DIALOG_SHEET_CLASSNAME).toContain("!min-w-0");
    expect(NATIVE_DIALOG_SHEET_CLASSNAME).toContain("overflow-y-auto");
    expect(NATIVE_DIALOG_FULL_CLASSNAME).toContain("!min-w-0");
    expect(NATIVE_DIALOG_FULL_CLASSNAME).toContain("overflow-hidden");
    expect(NATIVE_DIALOG_FULL_CLASSNAME).toContain("!flex-col");
  });

  it("keeps the search panel at the top, above the keyboard", () => {
    expect(NATIVE_DIALOG_TOP_CLASSNAME).toContain("!top-0");
    expect(NATIVE_DIALOG_TOP_CLASSNAME).toContain("!bottom-auto");
    expect(NATIVE_DIALOG_TOP_CLASSNAME).not.toContain("!bottom-0");
    expect(NATIVE_DIALOG_TOP_CLASSNAME).toContain("slide-in-from-top");
  });
});

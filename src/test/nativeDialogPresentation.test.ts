import { describe, expect, it } from "vitest";
import {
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
});

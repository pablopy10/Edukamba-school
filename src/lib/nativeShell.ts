/**
 * Capacitor shell bootstrap: StatusBar + Keyboard.
 * CSS owns safe-area insets (`--sat-r` / `--sab-r`); `ios.contentInset` must stay `never`.
 * Keyboard height is exposed as `--keyboard-inset` (px) on `document.documentElement`.
 */
import { Capacitor } from "@capacitor/core";
import { Keyboard, KeyboardResize } from "@capacitor/keyboard";
import { StatusBar, Style } from "@capacitor/status-bar";

function setKeyboardInset(px: number) {
  document.documentElement.style.setProperty("--keyboard-inset", `${Math.max(0, Math.round(px))}px`);
}

export async function initNativeShell(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  document.documentElement.classList.add("capacitor-native");
  document.documentElement.style.setProperty("--keyboard-inset", "0px");

  try {
    await StatusBar.setOverlaysWebView({ overlay: true });
    await StatusBar.setStyle({ style: Style.Light });
  } catch (err) {
    console.warn("[nativeShell] StatusBar", err);
  }

  try {
    if (Capacitor.getPlatform() === "ios") {
      await Keyboard.setResizeMode({ mode: KeyboardResize.Body });
    }
    await Keyboard.setScroll({ isDisabled: false });

    await Keyboard.addListener("keyboardWillShow", (info) => {
      setKeyboardInset(info.keyboardHeight);
    });
    await Keyboard.addListener("keyboardDidShow", (info) => {
      setKeyboardInset(info.keyboardHeight);
    });
    await Keyboard.addListener("keyboardWillHide", () => {
      setKeyboardInset(0);
    });
    await Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardInset(0);
    });
  } catch (err) {
    console.warn("[nativeShell] Keyboard", err);
  }
}

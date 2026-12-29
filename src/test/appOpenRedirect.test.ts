import { describe, expect, it } from "vitest";
import {
  normalizeAppOpenPath,
  resolveAppOpenWebUrl,
  shouldAttemptNativeAppOpen,
} from "@/lib/appOpenRedirect";

describe("appOpenRedirect", () => {
  it("keeps internal paths and rejects protocol-relative or absolute URLs", () => {
    expect(normalizeAppOpenPath("/presencas")).toBe("/presencas");
    expect(normalizeAppOpenPath("propinas")).toBe("/propinas");
    expect(normalizeAppOpenPath("//evil.example")).toBe("/dashboard");
    expect(normalizeAppOpenPath("https://evil.example")).toBe("/dashboard");
  });

  it("only accepts same-origin web fallbacks", () => {
    expect(resolveAppOpenWebUrl("/presencas", null, "http://localhost:8080")).toBe(
      "http://localhost:8080/presencas",
    );
    expect(
      resolveAppOpenWebUrl("/presencas", "http://localhost:8080/presencas", "http://localhost:8080"),
    ).toBe("http://localhost:8080/presencas");
    expect(
      resolveAppOpenWebUrl("/presencas", "https://www.edukamba.com/presencas", "http://localhost:8080"),
    ).toBe("http://localhost:8080/presencas");
  });

  it("attempts the native scheme only on mobile browsers", () => {
    expect(shouldAttemptNativeAppOpen("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", false)).toBe(true);
    expect(shouldAttemptNativeAppOpen("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false)).toBe(false);
    expect(shouldAttemptNativeAppOpen("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", true)).toBe(false);
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeWeekStrip } from "@/components/native/NativePageChrome";
import { nativeWeekdayShort } from "@/lib/nativeWeek";

afterEach(() => cleanup());

describe("Faixa semanal nativa", () => {
  it("usa abreviaturas curtas em português", () => {
    expect(nativeWeekdayShort("pt-PT", new Date(2026, 11, 28))).toBe("seg");
  });

  it("marca o dia escolhido e permite saltar para hoje", () => {
    const onSelectDay = vi.fn();
    render(
      <NativeWeekStrip
        locale="pt-PT"
        selectedDay={new Date(2026, 11, 30)}
        onSelectDay={onSelectDay}
        markedIso={new Set(["2026-12-30"])}
        todayLabel="Hoje"
        prevAria="Semana anterior"
        nextAria="Semana seguinte"
      />,
    );

    expect(screen.getByRole("button", { name: "qua 30" })).toBeTruthy();
    fireEvent.click(screen.getByText("Hoje"));
    expect(onSelectDay).toHaveBeenCalled();
  });
});

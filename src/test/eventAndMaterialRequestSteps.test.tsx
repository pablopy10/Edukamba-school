import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EventFormDialog } from "@/components/eventos/EventFormDialog";
import { MaterialRequestFormDialog } from "@/components/material/MaterialRequestFormDialog";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "pt" } }),
}));
vi.mock("@/context/AcademicYearContext", () => ({
  useAcademicYear: () => ({ selectedYearId: "year-1" }),
}));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/nativeApp", () => ({ isMobileAppExperience: () => false }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    then: (resolve: (value: { data: never[] }) => void) => resolve({ data: [] }),
  };
  return { supabase: { from: () => chain } };
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Diálogos em passos", () => {
  it("pede o título do evento antes de avançar", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    render(
      <EventFormDialog
        open
        onOpenChange={() => undefined}
        schoolId="school"
        event={null}
        onSaved={() => undefined}
      />,
    );

    expect(screen.queryByText("form.label_title")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "shared.continue" }));
    expect(screen.queryByText("form.label_title")).not.toBeNull();

    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Reunião de pais" } });
    fireEvent.click(screen.getByRole("button", { name: "shared.continue" }));
    expect(screen.queryByText("form.label_date")).not.toBeNull();
  });

  it("pede o material antes de avançar o pedido", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    render(
      <MaterialRequestFormDialog
        open
        onOpenChange={() => undefined}
        schoolId="school"
        userId="user"
        userName="Ana"
        request={null}
        classrooms={[{ id: "c1", name: "10A" }]}
        students={[{ id: "s1", full_name: "João", classroom_id: "c1" }]}
        onSaved={() => undefined}
      />,
    );

    expect(screen.queryByText("item_label")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "shared.continue" }));
    expect(screen.queryByText("item_label")).not.toBeNull();
  });
});

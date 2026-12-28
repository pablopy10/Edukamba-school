import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssessmentFormDialog } from "@/components/avaliacoes/AssessmentFormDialog";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/context/AcademicYearContext", () => ({
  useAcademicYear: () => ({ selectedYearId: null }),
}));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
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

describe("Nova avaliação em passos", () => {
  it("pede o título antes de avançar e chega à agenda", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    render(
      <AssessmentFormDialog
        open
        onOpenChange={() => undefined}
        schoolId="school"
        classrooms={[{ id: "c1", name: "10A" }]}
        subjects={[{ id: "s1", name: "Matemática" }]}
        teachers={[{ id: "t1", name: "Ana", subject_id: "s1" }]}
        onSaved={() => undefined}
        lockTeacherId="t1"
        lockSubjectId="s1"
      />,
    );

    expect(screen.queryByText("title_label")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "btn_continue" }));
    expect(screen.queryByText("title_label")).not.toBeNull();

    fireEvent.change(screen.getByPlaceholderText("title_placeholder"), { target: { value: "Teste de funções" } });
    fireEvent.click(screen.getByRole("button", { name: "btn_continue" }));
    expect(screen.queryByText("class_label")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "btn_continue" }));
    expect(screen.queryByText("class_label")).not.toBeNull();
  });
});

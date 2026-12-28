import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssessmentFormDialog } from "@/components/avaliacoes/AssessmentFormDialog";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/context/AcademicYearContext", () => ({
  useAcademicYear: () => ({ selectedYearId: null }),
}));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/nativeApp", () => ({ isMobileAppExperience: () => true }));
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

describe("Layout dos diálogos na app", () => {
  it("agrupa o conteúdo e deixa as ações no fundo", () => {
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

    const dialog = document.querySelector("[data-native-dialog]");
    const body = document.querySelector("[data-dialog-body]");
    const footer = document.querySelector("[data-dialog-footer]");
    const fields = document.querySelector(".content-start");

    expect(dialog).not.toBeNull();
    expect(body).not.toBeNull();
    expect(footer).not.toBeNull();
    expect(body?.contains(footer)).toBe(true);
    expect(fields).not.toBeNull();
    expect(screen.getByRole("button", { name: "btn_continue" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "btn_cancel" })).not.toBeNull();
  });
});

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HonorRollCard } from "@/components/dashboard/HonorRollCard";

const students = Array.from({ length: 8 }, (_, index) => ({
  student_id: `s${index + 1}`,
  full_name: `Aluno ${index + 1}`,
  average: 18 - index * 0.2,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/context/AcademicYearContext", () => ({
  useAcademicYear: () => ({ selectedYearId: "year-1", selectedYear: null }),
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    maybeSingle: async () => ({ data: null }),
    then: (resolve: (value: { data: never[] }) => void) => resolve({ data: [] }),
  };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: null } }) },
      from: () => chain,
      rpc: async () => ({ data: students, error: null }),
    },
  };
});

afterEach(() => cleanup());

describe("Quadro de honra", () => {
  it("mostra a lista com scroll depois dos cinco primeiros alunos", async () => {
    render(<HonorRollCard />);

    await waitFor(() => {
      expect(screen.queryByText("Aluno 1")).not.toBeNull();
    });

    expect(screen.queryByText("Aluno 8")).not.toBeNull();
    const list = screen.getByRole("list");
    expect(list.className).toContain("overflow-y-auto");
    expect(list.className).toContain("honor-roll-scroll");
    expect(list.className).toContain("max-h-[calc(5*2.25rem+4*0.5rem)]");
    expect(list.closest(".honor-roll-card")).not.toBeNull();
    expect(list.querySelectorAll("li")).toHaveLength(8);
  });
});

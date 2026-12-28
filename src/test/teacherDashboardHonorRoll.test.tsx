import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeRoleToday } from "@/components/dashboard/NativeRoleToday";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/dashboard/HonorRollCard", () => ({
  HonorRollCard: () => <p>Quadro de honra</p>,
}));
vi.mock("@/components/dashboard/ComplaintsCard", () => ({
  ComplaintsCard: () => <p>Reclamações</p>,
}));
vi.mock("@/components/dashboard/StudentTodayScheduleCard", () => ({
  StudentTodayScheduleCard: () => <p>Horário</p>,
}));

afterEach(() => cleanup());

describe("Painel do professor na app", () => {
  it("mostra o quadro de honra", () => {
    render(<NativeRoleToday role="TEACHER" />);
    expect(screen.queryByText("Quadro de honra")).not.toBeNull();
    expect(screen.queryByText("Reclamações")).not.toBeNull();
  });
});

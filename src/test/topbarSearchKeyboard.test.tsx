import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Topbar } from "@/components/dashboard/Topbar";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user-1", email: "user@example.com" } }),
}));
vi.mock("@/context/AcademicYearContext", () => ({
  useAcademicYear: () => ({ years: [], selectedYearId: null, setSelectedYearId: () => undefined }),
}));
vi.mock("@/context/SelectedChildContext", () => ({
  useSelectedChild: () => ({
    isParent: false,
    children: [],
    selectedChildId: null,
    setSelectedChildId: () => undefined,
  }),
}));
vi.mock("@/hooks/useOfflineSync", () => ({
  useOfflineSync: () => ({
    networkAvailableForSync: true,
    pendingCount: 0,
    syncing: false,
    syncMode: "auto",
    setSyncMode: () => undefined,
    syncNow: async () => ({ ok: true }),
  }),
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: null }),
    then: (resolve: (value: { count: number }) => void) => resolve({ count: 0 }),
  };
  return {
    supabase: {
      from: () => chain,
      channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
      removeChannel: () => undefined,
    },
  };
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

describe("Pesquisa na app", () => {
  it("foca o campo no topo para o teclado não o tapar", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(display-mode: standalone)" }));
    Object.defineProperty(window.navigator, "standalone", { configurable: true, value: true });

    render(
      <MemoryRouter>
        <Topbar />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Pesquisar" }));

    const input = screen.getByPlaceholderText("topbar.search_placeholder");
    expect(document.activeElement).toBe(input);
    const panel = document.querySelector("[data-native-dialog='top']");
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain("!top-0");
    expect(panel?.className).not.toContain("!bottom-0");
  });
});

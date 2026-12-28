import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { MobileBottomNav } from "@/components/dashboard/MobileBottomNav";
import { SchoolModuleAccessGate } from "@/components/SchoolModuleAccessGate";
import { isEnrollmentRestrictedInApp } from "@/lib/nativeApp";
import { isNavPathAllowedForRole } from "@/lib/staffNavAccess";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: "TEACHER", loading: false }) }));
vi.mock("@/context/ModulesContext", () => ({
  moduleMeta: { matriculas: { path: "/matriculas" }, avaliacoes: { path: "/avaliacoes" } },
  useModules: () => ({
    modules: {
      matriculas: true,
      avaliacoes: true,
      transportes: true,
      refeicoes: true,
      extracurriculares: true,
    },
    prefsReady: true,
  }),
}));
vi.mock("@/hooks/useSchoolPermissionMatrix", () => ({
  useSchoolPermissionMatrix: () => ({ loading: false, canReadModule: () => true }),
}));

function renderTeacherApp(path: string) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(display-mode: standalone)" }));
  render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar />
      <MobileBottomNav />
      <Routes>
        <Route path="/dashboard" element={<p>Painel</p>} />
        <Route path="/matriculas" element={<SchoolModuleAccessGate>Matrículas</SchoolModuleAccessGate>} />
        <Route path="/avaliacoes/*" element={<SchoolModuleAccessGate>Avaliações</SchoolModuleAccessGate>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Navegação do professor na app", () => {
  it("oculta Matrículas e recusa links diretos mesmo com o módulo ativo", () => {
    renderTeacherApp("/matriculas?tab=cobrancas");
    expect(screen.queryByText("Painel")).not.toBeNull();
    expect(screen.queryByRole("link", { name: "nav.enrollments" })).toBeNull();
    expect(isEnrollmentRestrictedInApp("PARENT")).toBe(false);
    expect(isNavPathAllowedForRole("PARENT", "/matriculas")).toBe(true);
  });

  it("abre Avaliações pelo menu lateral e mantém o atalho inferior", () => {
    renderTeacherApp("/dashboard");
    const links = screen.getAllByRole("link", { name: "nav.assessments" });
    expect(links).toHaveLength(2);
    fireEvent.click(links[0]);
    expect(screen.queryByText("Avaliações")).not.toBeNull();
    expect(isNavPathAllowedForRole("TEACHER", "/avaliacoes/123/notas")).toBe(true);
  });

  it("preserva as rotas no navegador normal", () => {
    expect(isNavPathAllowedForRole("TEACHER", "/matriculas")).toBe(true);
    expect(isNavPathAllowedForRole("TEACHER", "/avaliacoes")).toBe(true);
  });

  it("oculta Transporte, Refeições e Extracurriculares no menu do professor", () => {
    renderTeacherApp("/dashboard");
    expect(screen.queryByRole("link", { name: "nav.transport" })).toBeNull();
    expect(screen.queryByRole("link", { name: "nav.meals" })).toBeNull();
    expect(screen.queryByRole("link", { name: "nav.extracurricular" })).toBeNull();
    expect(isNavPathAllowedForRole("TEACHER", "/transportes")).toBe(false);
    expect(isNavPathAllowedForRole("TEACHER", "/refeicoes")).toBe(false);
    expect(isNavPathAllowedForRole("TEACHER", "/extracurriculares")).toBe(false);
    expect(isNavPathAllowedForRole("PARENT", "/transportes")).toBe(true);
    expect(isNavPathAllowedForRole("PARENT", "/refeicoes")).toBe(true);
    expect(isNavPathAllowedForRole("PARENT", "/extracurriculares")).toBe(true);
  });

  it("não mostra Notificações no menu lateral da app", () => {
    renderTeacherApp("/dashboard");
    expect(screen.queryByRole("link", { name: "nav.notifications" })).toBeNull();
    expect(isNavPathAllowedForRole("TEACHER", "/notificacoes")).toBe(true);
  });
});

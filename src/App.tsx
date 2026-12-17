import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ResumePausedMutationsBridge } from "@/components/ResumePausedMutationsBridge";
import { QueryPersistenceAuthSync } from "@/components/QueryPersistenceAuthSync";
import { persistQueryOptions } from "@/lib/persistQueryOptions";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Index from "./pages/Index.tsx";
import { NativeAppRoot } from "./components/NativeAppRoot.tsx";
import Auth from "./pages/Auth.tsx";
import Onboarding from "./pages/Onboarding.tsx";
import Termos from "./pages/Termos.tsx";
import Privacidade from "./pages/Privacidade.tsx";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { DashboardShell } from "./components/dashboard/DashboardShell";
import NotFound from "./pages/NotFound.tsx";
import AppOpen from "./pages/AppOpen.tsx";
import Alunos from "./pages/Alunos.tsx";
import AlunoPerfil from "./pages/AlunoPerfil.tsx";
import Professores from "./pages/Professores.tsx";
import ProfessorPerfil from "./pages/ProfessorPerfil.tsx";
import Matriculas from "./pages/Matriculas.tsx";
import Cursos from "./pages/Cursos.tsx";
import Turmas from "./pages/Turmas.tsx";
import TurmaDetalhe from "./pages/TurmaDetalhe.tsx";
import Disciplinas from "./pages/Disciplinas.tsx";
import DisciplinaDetalhe from "./pages/DisciplinaDetalhe.tsx";
import Educadores from "./pages/Educadores.tsx";
import Presencas from "./pages/Presencas.tsx";
import Horarios from "./pages/Horarios.tsx";
import Avaliacoes from "./pages/Avaliacoes.tsx";
import AvaliacaoNotas from "./pages/AvaliacaoNotas.tsx";
import Notas from "./pages/Notas.tsx";
import Eventos from "./pages/Eventos.tsx";
import Extracurriculares from "./pages/Extracurriculares.tsx";
import Pedidos from "./pages/Pedidos.tsx";
import Reclamacoes from "./pages/Reclamacoes.tsx";
import Material from "./pages/Material.tsx";
import Propinas from "./pages/Propinas.tsx";
import HistoricoPagamentosEncarregado from "./pages/HistoricoPagamentosEncarregado.tsx";
import Financas from "./pages/Financas.tsx";
import FinanceiroCobrancas from "./pages/FinanceiroCobrancas.tsx";
import FinanceiroDocumentos from "./pages/FinanceiroDocumentos.tsx";
import FinanceiroTesouraria from "./pages/FinanceiroTesouraria.tsx";
import FinanceiroCredito from "./pages/FinanceiroCredito.tsx";
import FinanceiroFaturas from "./pages/FinanceiroFaturas.tsx";
import Relatorios from "./pages/Relatorios.tsx";
import Perfil from "./pages/Perfil.tsx";
import Definicoes from "./pages/Definicoes.tsx";
import Modulos from "./pages/Modulos.tsx";
import Notificacoes from "./pages/Notificacoes.tsx";
import Chat from "./pages/Chat.tsx";
import Pesquisa from "./pages/Pesquisa.tsx";
import Transportes from "./pages/Transportes.tsx";
import Refeicoes from "./pages/Refeicoes.tsx";
import Documentos from "./pages/Documentos.tsx";
import DocumentSign from "./pages/DocumentSign.tsx";
import SuperAdminPortal from "@/pages/super/SuperAdminPortal.tsx";
import SuperOverview from "@/pages/super/SuperOverview.tsx";
import SuperSchools from "@/pages/super/SuperSchools.tsx";
import SuperCrm from "@/pages/super/SuperCrm.tsx";
import SuperProformaInvoices from "@/pages/super/SuperProformaInvoices.tsx";
import SuperAudit from "@/pages/super/SuperAudit.tsx";
import Orcamentos from "./pages/Orcamentos.tsx";
import FaturaPublica from "./pages/FaturaPublica.tsx";
import SchoolPublicSite from "./pages/SchoolPublicSite.tsx";
import PreEnrollmentPortal from "./pages/PreEnrollmentPortal.tsx";
import VerificarDocumento from "./pages/VerificarDocumento.tsx";
import WebsiteStudio from "./pages/WebsiteStudio.tsx";
import LeadsCrm from "./pages/LeadsCrm.tsx";
import { ModulesProvider } from "./context/ModulesContext";
import { AcademicYearProvider } from "./context/AcademicYearContext";
import { UserRoleProvider, useUserRole } from "./hooks/useUserRole";
import { useParentChildren } from "./hooks/useParentChildren";
import {
  canOpenDefinicoesPage,
  canOpenFinanceiroPage,
  canOpenModulosPage,
  canOpenPagamentosPage,
} from "@/lib/staffNavAccess";
import { SelectedChildProvider } from "./context/SelectedChildContext";
import { OfflineSyncProvider } from "@/hooks/useOfflineSync";
import { queryClient } from "@/lib/queryClient";
import { OneSignalWebBridge } from "@/components/OneSignalWebBridge";
import { LanguageSyncBridge } from "@/components/LanguageSyncBridge";
import { OpenInAppBanner } from "@/components/OpenInAppBanner";
import { ScrollToTop } from "@/components/ScrollToTop";
import { TenantHostGate } from "@/components/TenantHostGate";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { OfflineBanner } from "@/components/pwa/OfflineBanner";
import { InstallPwaBanner } from "@/components/pwa/InstallPwaBanner";
import { PwaManifestBridge } from "@/components/pwa/PwaManifestBridge";
import { EnablePushPrompt } from "@/components/pwa/EnablePushPrompt";
import Offline from "./pages/Offline.tsx";

function RouteSpinner() {
  return (
    <div className="flex h-[40vh] min-h-[12rem] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
}

/** Bloqueio directo por URL — Admin/Super em módulos; Admin/Super/Director em definições. */
/** Timesheet desactivado nesta versão — redirecciona para o dashboard. */
function TimesheetUnavailableRoute() {
  return <Navigate to="/dashboard" replace />;
}

function GatedModulosRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (!canOpenModulosPage(role)) return <Navigate to="/dashboard" replace />;
  return <Modulos />;
}

function GatedDefinicoesRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (!canOpenDefinicoesPage(role)) return <Navigate to="/dashboard" replace />;
  return <Definicoes />;
}

function GatedPropinasRoute() {
  const { role, loading } = useUserRole();
  const { isParent, loading: parentLoading } = useParentChildren();
  if (loading || parentLoading) return <RouteSpinner />;
  if (!canOpenPagamentosPage(role, isParent)) return <Navigate to="/dashboard" replace />;
  return <Propinas />;
}

function GatedHistoricoPagamentosRoute() {
  const { role, loading } = useUserRole();
  const { isParent, loading: parentLoading } = useParentChildren();
  if (loading || parentLoading) return <RouteSpinner />;
  if (!canOpenPagamentosPage(role, isParent)) return <Navigate to="/dashboard" replace />;
  if (!isParent) return <Navigate to="/financeiro/documentos" replace />;
  return <HistoricoPagamentosEncarregado />;
}

function GatedFinanceiroCobrancasRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (!canOpenFinanceiroPage(role)) return <Navigate to="/dashboard" replace />;
  return <FinanceiroCobrancas />;
}

function GatedFinanceiroDocumentosRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (!canOpenFinanceiroPage(role)) return <Navigate to="/dashboard" replace />;
  return <FinanceiroDocumentos />;
}

function GatedFinanceiroTesourariaRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (!canOpenFinanceiroPage(role)) return <Navigate to="/dashboard" replace />;
  return <FinanceiroTesouraria />;
}

function GatedFinanceiroCreditoRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (!canOpenFinanceiroPage(role)) return <Navigate to="/dashboard" replace />;
  return <FinanceiroCredito />;
}

function GatedFinanceiroFaturasRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (!canOpenFinanceiroPage(role)) return <Navigate to="/dashboard" replace />;
  return <FinanceiroFaturas />;
}

/** Admin/Director gerem; outros membros só vêem as próprias (deep-link de notificação). */
function GatedReclamacoesRoute() {
  const { role, loading } = useUserRole();
  if (loading) return <RouteSpinner />;
  if (role == null || role === "STUDENT") return <Navigate to="/dashboard" replace />;
  return <Reclamacoes />;
}

const App = () => (
  <PersistQueryClientProvider
    client={queryClient}
    persistOptions={persistQueryOptions}
    onError={() => console.error("[query-persist] restore failed")}
  >
    <ResumePausedMutationsBridge />
    <QueryPersistenceAuthSync />
    <OfflineSyncProvider>
      <ModulesProvider>
        <AcademicYearProvider>
          <UserRoleProvider>
            <SelectedChildProvider>
              <TooltipProvider>
                <BrowserRouter
                  future={{
                    v7_startTransition: true,
                    v7_relativeSplatPath: true,
                  }}
                >
                  {/* Toasters dentro do Router: descrições com <Link> não quebram (basename context). */}
                  <Toaster />
                  <Sonner />
                  <ScrollToTop />
                  <ServiceWorkerRegister />
                  <PwaManifestBridge />
                  <OfflineBanner />
                  <InstallPwaBanner />
                  <EnablePushPrompt />
                  <OneSignalWebBridge />
                  <LanguageSyncBridge />
                  <OpenInAppBanner />
                  <TenantHostGate>
                  <Routes>
                    <Route path="/" element={<NativeAppRoot />} />
                    <Route path="/auth" element={<Auth />} />
                    <Route path="/offline" element={<Offline />} />
                    <Route path="/app-open" element={<AppOpen />} />
                    <Route path="/termos" element={<Termos />} />
                    <Route path="/privacidade" element={<Privacidade />} />
                    <Route path="/fatura/:invoiceId" element={<FaturaPublica />} />
                    <Route path="/verificar/:code" element={<VerificarDocumento />} />
                    <Route path="/s/:slug" element={<SchoolPublicSite />} />
                    <Route path="/s/:slug/pre-matricula" element={<PreEnrollmentPortal />} />

                    <Route element={<ProtectedRoute />}>
                      <Route path="/onboarding" element={<Onboarding />} />
                      <Route path="/super" element={<SuperAdminPortal />}>
                        <Route index element={<SuperOverview />} />
                        <Route path="escolas" element={<SuperSchools />} />
                        <Route path="crm" element={<SuperCrm />} />
                        <Route path="proforma-invoices" element={<SuperProformaInvoices />} />
                        <Route path="auditoria" element={<SuperAudit />} />
                      </Route>
                      <Route element={<DashboardShell />}>
                        <Route path="/dashboard" element={<Index />} />
                        <Route path="/alunos" element={<Alunos />} />
                        <Route path="/alunos/:id" element={<AlunoPerfil />} />
                        <Route path="/professores" element={<Professores />} />
                        <Route path="/professores/perfil/:profileId" element={<ProfessorPerfil />} />
                        <Route path="/professores/:id" element={<ProfessorPerfil />} />
                        <Route path="/matriculas" element={<Matriculas />} />
                        <Route path="/cursos" element={<Cursos />} />
                        <Route path="/turmas" element={<Turmas />} />
                        <Route path="/turmas/:id" element={<TurmaDetalhe />} />
                        <Route path="/disciplinas" element={<Disciplinas />} />
                        <Route path="/disciplinas/:id" element={<DisciplinaDetalhe />} />
                        <Route path="/educadores" element={<Educadores />} />
                        <Route path="/presencas" element={<Presencas />} />
                        <Route path="/horario" element={<Horarios />} />
                        <Route path="/horarios" element={<Horarios />} />
                        <Route path="/avaliacoes" element={<Avaliacoes />} />
                        <Route path="/avaliacoes/:id/notas" element={<AvaliacaoNotas />} />
                        <Route path="/notas" element={<Notas />} />
                        <Route path="/eventos" element={<Eventos />} />
                        <Route path="/propinas" element={<GatedPropinasRoute />} />
                        <Route path="/pagamentos" element={<Navigate to="/propinas" replace />} />
                        <Route path="/extracurriculares" element={<Extracurriculares />} />
                        <Route path="/pedidos" element={<Pedidos />} />
                        <Route path="/reclamacoes" element={<GatedReclamacoesRoute />} />
                        <Route path="/material" element={<Material />} />
                        <Route path="/propinas/historico" element={<GatedHistoricoPagamentosRoute />} />
                        <Route path="/financeiro/cobrancas" element={<GatedFinanceiroCobrancasRoute />} />
                        <Route path="/financeiro/documentos" element={<GatedFinanceiroDocumentosRoute />} />
                        <Route path="/financeiro/tesouraria" element={<GatedFinanceiroTesourariaRoute />} />
                        <Route path="/financeiro/credito" element={<GatedFinanceiroCreditoRoute />} />
                        <Route path="/financeiro/faturas" element={<GatedFinanceiroFaturasRoute />} />
                        <Route path="/financas" element={<Financas />} />
                        <Route path="/relatorios" element={<Relatorios />} />
                        <Route path="/timesheet" element={<TimesheetUnavailableRoute />} />
                        <Route path="/perfil" element={<Perfil />} />
                        <Route path="/definicoes" element={<GatedDefinicoesRoute />} />
                        <Route path="/modulos" element={<GatedModulosRoute />} />
                        <Route path="/notificacoes" element={<Notificacoes />} />
                        <Route path="/chat" element={<Chat />} />
                        <Route path="/pesquisa" element={<Pesquisa />} />
                        <Route path="/transportes" element={<Transportes />} />
                        <Route path="/refeicoes" element={<Refeicoes />} />
                        <Route path="/documentos" element={<Documentos />} />
                        <Route path="/documentos/assinar/:requestId" element={<DocumentSign />} />
                        <Route path="/orcamentos" element={<Orcamentos />} />
                        <Route path="/website" element={<WebsiteStudio />} />
                        <Route path="/leads" element={<LeadsCrm />} />
                        <Route path="*" element={<NotFound />} />
                      </Route>
                    </Route>

                    <Route path="*" element={<NotFound />} />
                  </Routes>
                  </TenantHostGate>
                </BrowserRouter>
              </TooltipProvider>
            </SelectedChildProvider>
          </UserRoleProvider>
        </AcademicYearProvider>
      </ModulesProvider>
    </OfflineSyncProvider>
  </PersistQueryClientProvider>
);

export default App;

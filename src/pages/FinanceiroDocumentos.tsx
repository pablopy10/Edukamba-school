import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Ban, FileDown, FileText, Loader2, MoreVertical, PenLine, Printer, Receipt, RefreshCw, Search,
} from "lucide-react";
import { ManualInvoiceComposerPanel } from "@/components/finance/ManualInvoiceComposerPanel";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { SaftExportCard } from "@/components/fiscal/SaftExportCard";
import { CreditNoteModal } from "@/components/fiscal/CreditNoteModal";
import { downloadFiscalInvoicePdfById, downloadThermalInvoicePdfById } from "@/lib/fiscal/downloadFiscalInvoicePdf";
import { invokeCancelFiscalInvoice } from "@/lib/fiscal/invokeCancelFiscalInvoice";
import { invokeEstornoRE } from "@/lib/fiscal/invokeEstornoRE";
import { settleFtWithReceipt, creditAndReopenBilling } from "@/lib/fiscal/billingLedgerService";
import {
  FISCAL_CANCELLATION_REASON_CODES,
  FISCAL_CANCELLATION_REASON_LABELS_PT,
  type FiscalCancellationReasonCode,
  resolveCancellationReasonText,
} from "@/lib/fiscal/cancellationReasons";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { isMobileAppExperience } from "@/lib/nativeApp";
import { useUserRole } from "@/hooks/useUserRole";
import { canCancelFiscalInvoice, canValidateSchoolPaymentProofs } from "@/lib/schoolStaffRoles";
import { cn } from "@/lib/utils";

type SchoolInvoiceItem = {
  id: string;
  document_number: string | null;
  doc_type: string | null;
  invoice_date: string | null;
  gross_total: number | null;
  net_total: number | null;
  tax_payable: number | null;
  cliente_nome: string | null;
  cliente_nif: string | null;
  invoice_status: string | null;
  created_at: string;
  pdf_url: string | null;
  credit_status?: string | null;
  credited_amount?: number | null;
};

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

type DocumentosTab = "invoices" | "emitir" | "saft";

function parseDocumentosTab(raw: string | null): DocumentosTab {
  if (raw === "emitir") return "emitir";
  if (raw === "saft") return "saft";
  return "invoices";
}

export default function FinanceiroDocumentos() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseDocumentosTab(searchParams.get("tab"));
  const native = isMobileAppExperience();
  const { role } = useUserRole();
  const canCancel = canCancelFiscalInvoice(role);
  const canSaft = !!(role && canValidateSchoolPaymentProofs(role)) && !native;

  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [invoicesList, setInvoicesList] = useState<SchoolInvoiceItem[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [downloadingInvId, setDownloadingInvId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "valid" | "cancelled">("all");

  const [cancelDialog, setCancelDialog] = useState<{
    invoiceId: string;
    documentNumber: string | null;
  } | null>(null);
  const [cancelReasonCode, setCancelReasonCode] = useState<FiscalCancellationReasonCode>("data_error_nif");
  const [cancelReasonOther, setCancelReasonOther] = useState("");
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [creditNoteTarget, setCreditNoteTarget] = useState<{
    invoiceId: string;
    documentNumber: string;
    grossTotal: number;
    alreadyCredited: number;
  } | null>(null);

  const resolveSchoolId = useCallback(async () => {
    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id")
      .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
      .single();
    return effectiveSchoolIdFromProfile(profile);
  }, []);

  const loadInvoices = useCallback(async () => {
    const sId = schoolId ?? (await resolveSchoolId());
    if (!sId) return;
    if (!schoolId) setSchoolId(sId);
    setInvoicesLoading(true);
    try {
      const { data, error } = await supabase
        .from("invoices")
        .select(
          "id, document_number, doc_type, invoice_date, gross_total, net_total, tax_payable, cliente_nome, cliente_nif, invoice_status, created_at, pdf_url, credit_status, credited_amount",
        )
        .eq("school_id", sId)
        .order("created_at", { ascending: false });
      if (error) {
        toast({ title: "Erro a carregar documentos", description: error.message, variant: "destructive" });
        return;
      }
      setInvoicesList((data ?? []) as SchoolInvoiceItem[]);
    } finally {
      setInvoicesLoading(false);
    }
  }, [schoolId, resolveSchoolId]);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoicesList.filter((inv) => {
      const cancelled = inv.invoice_status === "A";
      if (statusFilter === "valid" && cancelled) return false;
      if (statusFilter === "cancelled" && !cancelled) return false;
      if (!q) return true;
      const hay = [
        inv.document_number,
        inv.doc_type,
        inv.cliente_nome,
        inv.cliente_nif,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [invoicesList, search, statusFilter]);

  const invoicesPagination = useClientPagination(filteredInvoices, `${search}|${statusFilter}`);

  const handleDownloadInvoice = async (invId: string, docNum?: string | null) => {
    setDownloadingInvId(invId);
    try {
      await downloadFiscalInvoicePdfById(invId);
      toast({
        title: "PDF descarregado",
        description: docNum ? `Documento ${docNum} transferido com sucesso.` : "Documento transferido com sucesso.",
      });
    } catch (e: unknown) {
      toast({
        title: "Erro ao descarregar PDF",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    } finally {
      setDownloadingInvId(null);
    }
  };

  const confirmCancelInvoice = async () => {
    if (!cancelDialog) return;
    let reasonText: string;
    try {
      reasonText = resolveCancellationReasonText(cancelReasonCode, cancelReasonOther);
    } catch (e: unknown) {
      toast({
        title: "Motivo inválido",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
      return;
    }
    setCancellingId(cancelDialog.invoiceId);
    const fx = await invokeCancelFiscalInvoice(cancelDialog.invoiceId, reasonText);
    if (!fx.ok && fx.requireNcOrRe) {
      const re = await invokeEstornoRE(cancelDialog.invoiceId, reasonText);
      setCancellingId(null);
      if (!re.ok) {
        toast({
          title: "Use NC ou RE",
          description: fx.message + (re.message ? ` Estorno: ${re.message}` : ""),
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Estorno RE emitido",
        description: re.document_number || "Documento comunicado — cancelamento directo bloqueado; emitido RE.",
      });
      setCancelDialog(null);
      setCancelReasonOther("");
      setCancelReasonCode("data_error_nif");
      void loadInvoices();
      return;
    }
    setCancellingId(null);
    if (!fx.ok) {
      toast({ title: "Não foi possível anular", description: fx.message, variant: "destructive" });
      return;
    }
    toast({
      title: "Documento anulado",
      description: fx.documentNumber
        ? `${fx.documentNumber} foi anulado.`
        : "A fatura foi anulada.",
    });
    setCancelDialog(null);
    setCancelReasonOther("");
    setCancelReasonCode("data_error_nif");
    void loadInvoices();
  };

  const setTab = (next: DocumentosTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === "invoices") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Documentos</h1>
            <p className="text-sm text-muted-foreground">
              {tab === "emitir"
                ? "Assistente em 4 passos: tipo, cliente, itens e emissão."
                : tab === "saft"
                  ? "Exportação SAF-T e séries fiscais."
                  : "Histórico de faturas e recibos emitidos."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {tab !== "invoices" ? (
              <Button type="button" variant="outline" onClick={() => setTab("invoices")}>
                Voltar ao histórico
              </Button>
            ) : (
              <>
                {canSaft && schoolId ? (
                  <Button type="button" variant="outline" className="gap-1.5" onClick={() => setTab("saft")}>
                    <FileText className="h-4 w-4" />
                    SAF-T
                  </Button>
                ) : null}
                <Button type="button" className="gap-1.5" onClick={() => setTab("emitir")}>
                  <PenLine className="h-4 w-4" />
                  Emitir fatura
                </Button>
              </>
            )}
          </div>
        </div>
        <FinanceiroSubnav />
      </div>

      {tab === "emitir" ? (
        <ManualInvoiceComposerPanel />
      ) : tab === "saft" && canSaft && schoolId ? (
        <SaftExportCard schoolId={schoolId} />
      ) : (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Receipt className="h-5 w-5 text-primary" /> Emitidos
                  </CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Pesquisa por número, NIF ou adquirente.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  disabled={invoicesLoading}
                  onClick={() => void loadInvoices()}
                >
                  <RefreshCw className={cn("h-4 w-4", invoicesLoading && "animate-spin")} />
                  Atualizar
                </Button>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Pesquisar número, NIF, cliente…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}>
                  <SelectTrigger className="w-full sm:w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os estados</SelectItem>
                    <SelectItem value="valid">Válidos</SelectItem>
                    <SelectItem value="cancelled">Anulados</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {invoicesLoading ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : filteredInvoices.length === 0 ? (
                <div className="py-12 text-center">
                  <Receipt className="mx-auto mb-3 h-12 w-12 text-muted-foreground/40" />
                  <p className="text-base font-medium">
                    {invoicesList.length === 0 ? "Nenhum documento emitido ainda" : "Nenhum resultado para a pesquisa"}
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                    Os documentos são gerados ao validar cobranças no hub Financeiro ou nas abas de pagamentos dos módulos.
                  </p>
                  <div className="mt-4">
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/financeiro/cobrancas">Ir para Cobranças</Link>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="px-3 py-2.5">Documento</th>
                        <th className="px-3 py-2.5">Tipo</th>
                        <th className="px-3 py-2.5">Data</th>
                        <th className="px-3 py-2.5">Cliente / Adquirente</th>
                        <th className="px-3 py-2.5">NIF</th>
                        <th className="px-3 py-2.5 text-right">Total</th>
                        <th className="px-3 py-2.5 text-center">Estado</th>
                        <th className="px-3 py-2.5 text-right">Acções</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoicesPagination.paged.map((inv) => {
                        const isCancelled = inv.invoice_status === "A";
                        const isFullyCredited = inv.credit_status === "FULLY_CREDITED";
                        const hasNc =
                          inv.credit_status === "FULLY_CREDITED" || inv.credit_status === "PARTIALLY_CREDITED";
                        const isDownloading = downloadingInvId === inv.id;
                        const isBusy = cancellingId === inv.id || isDownloading;
                        const docLabel = inv.document_number || inv.doc_type || "Documento";
                        const blockFiscalActions = isCancelled || isFullyCredited;
                        return (
                          <tr key={inv.id} className="border-b transition-colors hover:bg-muted/30">
                            <td className="px-3 py-3">
                              <span className="font-mono font-semibold text-primary">{docLabel}</span>
                            </td>
                            <td className="px-3 py-3 text-muted-foreground">{inv.doc_type || "—"}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                              {inv.invoice_date
                                ? new Date(inv.invoice_date).toLocaleDateString("pt-PT")
                                : new Date(inv.created_at).toLocaleDateString("pt-PT")}
                            </td>
                            <td className="px-3 py-3 font-medium">{inv.cliente_nome || "Consumidor Final"}</td>
                            <td className="px-3 py-3 font-mono text-xs text-muted-foreground">
                              {inv.cliente_nif || "999999999"}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold">
                              {fmtAOA(Number(inv.gross_total || 0))}
                            </td>
                            <td className="px-3 py-3 text-center">
                              {isCancelled ? (
                                <Badge variant="outline" className="border-destructive text-xs text-destructive">
                                  Anulado
                                </Badge>
                              ) : hasNc ? (
                                <Badge variant="secondary" className="border-0 bg-amber-500/10 text-xs font-normal text-amber-800 dark:text-amber-300">
                                  Com NC
                                </Badge>
                              ) : (
                                <Badge variant="secondary" className="border-0 bg-emerald-500/10 text-xs font-normal text-emerald-700 dark:text-emerald-400">
                                  Válido
                                </Badge>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5" disabled={isBusy}>
                                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MoreVertical className="h-3.5 w-3.5" />}
                                    Acções
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-56">
                                  <DropdownMenuItem
                                    className="cursor-pointer gap-2"
                                    onClick={() => void handleDownloadInvoice(inv.id, inv.document_number)}
                                  >
                                    <FileDown className="h-4 w-4" />
                                    Descarregar PDF A4
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className="cursor-pointer gap-2"
                                    onClick={() => {
                                      void (async () => {
                                        setDownloadingInvId(inv.id);
                                        try {
                                          await downloadThermalInvoicePdfById(inv.id, 80);
                                          toast({ title: "Ticket 80mm descarregado" });
                                        } catch (e: unknown) {
                                          toast({
                                            title: "Erro térmico",
                                            description: e instanceof Error ? e.message : String(e),
                                            variant: "destructive",
                                          });
                                        } finally {
                                          setDownloadingInvId(null);
                                        }
                                      })();
                                    }}
                                  >
                                    <Printer className="h-4 w-4" />
                                    PDF térmico 80mm
                                  </DropdownMenuItem>
                                  {canCancel && (
                                    <>
                                      <DropdownMenuSeparator />
                                      {(inv.doc_type || "").toUpperCase() === "FT" && !blockFiscalActions && (
                                        <DropdownMenuItem
                                          className="cursor-pointer gap-2"
                                          onClick={() => {
                                            void (async () => {
                                              if (!schoolId) return;
                                              setCancellingId(inv.id);
                                              const fx = await settleFtWithReceipt({
                                                ftInvoiceId: inv.id,
                                                amountPaid: Number(inv.gross_total || 0),
                                                schoolId,
                                                customerName: inv.cliente_nome,
                                                customerNif: inv.cliente_nif,
                                              });
                                              setCancellingId(null);
                                              if (!fx.ok) {
                                                toast({
                                                  title: "RC",
                                                  description: fx.message,
                                                  variant: "destructive",
                                                });
                                                return;
                                              }
                                              toast({
                                                title: "Recibo emitido",
                                                description: fx.documentNumber || "FT liquidada via RC; lançamentos PAID.",
                                              });
                                              void loadInvoices();
                                            })();
                                          }}
                                        >
                                          <Receipt className="h-4 w-4" />
                                          Liquidar com RC
                                        </DropdownMenuItem>
                                      )}
                                      {Number(inv.gross_total || 0) - Number(inv.credited_amount || 0) > 0.01 &&
                                        ["FR", "FT"].includes(String(inv.doc_type || "").toUpperCase()) && (
                                        <DropdownMenuItem
                                          className="cursor-pointer gap-2 text-amber-700 focus:text-amber-700 dark:text-amber-400"
                                          disabled={blockFiscalActions}
                                          onClick={() => {
                                            if (blockFiscalActions) return;
                                            setCreditNoteTarget({
                                              invoiceId: inv.id,
                                              documentNumber: docLabel,
                                              grossTotal: Number(inv.gross_total || 0),
                                              alreadyCredited: Number(inv.credited_amount || 0),
                                            });
                                          }}
                                        >
                                          <Receipt className="h-4 w-4" />
                                          Emitir Nota de Crédito (NC)
                                        </DropdownMenuItem>
                                      )}
                                      <DropdownMenuItem
                                        className="cursor-pointer gap-2 text-amber-800"
                                        disabled={blockFiscalActions}
                                        onClick={() => {
                                          if (blockFiscalActions) return;
                                          void (async () => {
                                            const reason = window.prompt("Motivo do estorno RE (mín. 6 caracteres):");
                                            if (!reason || reason.trim().length < 6) return;
                                            setCancellingId(inv.id);
                                            const fx = await creditAndReopenBilling({
                                              invoiceId: inv.id,
                                              reason: reason.trim(),
                                              mode: "RE",
                                            });
                                            setCancellingId(null);
                                            if (!fx.ok) {
                                              toast({ title: "RE", description: fx.message, variant: "destructive" });
                                              return;
                                            }
                                            toast({
                                              title: "Estorno RE",
                                              description: fx.documentNumber || "Lançamentos reabertos no ledger.",
                                            });
                                            void loadInvoices();
                                          })();
                                        }}
                                      >
                                        <Ban className="h-4 w-4" />
                                        Estorno RE + reabrir ledger
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        className="cursor-pointer gap-2 text-muted-foreground focus:text-destructive"
                                        disabled={blockFiscalActions}
                                        onClick={() => {
                                          if (blockFiscalActions) return;
                                          setCancelReasonCode("data_error_nif");
                                          setCancelReasonOther("");
                                          setCancelDialog({
                                            invoiceId: inv.id,
                                            documentNumber: inv.document_number,
                                          });
                                        }}
                                      >
                                        <Ban className="h-4 w-4" />
                                        Anulação formal (avançado)
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {!invoicesLoading && filteredInvoices.length > 0 && (
                <ListPaginationFooter
                  pageFrom={invoicesPagination.pageFrom}
                  pageTo={invoicesPagination.pageTo}
                  total={filteredInvoices.length}
                  currentPage={invoicesPagination.page}
                  totalPages={invoicesPagination.totalPages}
                  onPrev={invoicesPagination.goPrev}
                  onNext={invoicesPagination.goNext}
                  canPrev={invoicesPagination.canPrev}
                  canNext={invoicesPagination.canNext}
                />
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog
        open={!!cancelDialog}
        onOpenChange={(o) => {
          if (!o && !cancellingId) {
            setCancelDialog(null);
            setCancelReasonOther("");
            setCancelReasonCode("data_error_nif");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Anulação formal (avançado)</DialogTitle>
            <DialogDescription>
              {cancelDialog?.documentNumber
                ? `Anulação formal de ${cancelDialog.documentNumber}. Preferir Nota de Crédito para rectificações. Esta acção é irreversível e fica registada para a AGT.`
                : "Anulação formal do documento. Preferir Nota de Crédito para rectificações. Esta acção é irreversível."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label>Motivo da anulação</Label>
              <Select
                value={cancelReasonCode}
                onValueChange={(v) => setCancelReasonCode(v as FiscalCancellationReasonCode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FISCAL_CANCELLATION_REASON_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {FISCAL_CANCELLATION_REASON_LABELS_PT[code]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {cancelReasonCode === "other" && (
              <div className="grid gap-2">
                <Label htmlFor="fin-cancel-reason-other">Descreva o motivo</Label>
                <Textarea
                  id="fin-cancel-reason-other"
                  rows={3}
                  value={cancelReasonOther}
                  onChange={(e) => setCancelReasonOther(e.target.value)}
                  placeholder="Motivo detalhado (mín. 6 caracteres)"
                />
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Preferir Nota de Crédito quando o documento deve ser rectificado em vez de anulado.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={!!cancellingId} onClick={() => setCancelDialog(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={!!cancellingId} onClick={() => void confirmCancelInvoice()}>
              {cancellingId ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Ban className="mr-2 h-4 w-4" />}
              Confirmar anulação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {creditNoteTarget && (
        <CreditNoteModal
          isOpen={!!creditNoteTarget}
          onClose={() => setCreditNoteTarget(null)}
          invoiceId={creditNoteTarget.invoiceId}
          documentNumber={creditNoteTarget.documentNumber}
          grossTotal={creditNoteTarget.grossTotal}
          alreadyCredited={creditNoteTarget.alreadyCredited}
          onSuccess={() => {
            const invId = creditNoteTarget.invoiceId;
            setCreditNoteTarget(null);
            void (async () => {
              await supabase.rpc("reopen_billing_items_after_credit", {
                p_original_invoice_id: invId,
                p_full: true,
              });
              void loadInvoices();
            })();
          }}
        />
      )}
    </div>
  );
}

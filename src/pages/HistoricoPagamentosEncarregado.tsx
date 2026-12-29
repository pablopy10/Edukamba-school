import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useParentChildren } from "@/hooks/useParentChildren";
import { ArrowLeft, ExternalLink, Loader2 } from "lucide-react";
import type { Tables } from "@/integrations/supabase/types";
import {
  guardianInvoiceViewPath,
  openFiscalInvoiceForGuardian,
  shouldOpenInvoiceInAppView,
} from "@/lib/fiscal/downloadFiscalInvoicePdf";
import { CreditNoteBadge, CreditNoteAmountDisplay } from "@/components/fiscal/CreditNoteBadge";

type PaymentRow = {
  id: string;
  amount_paid: number;
  payment_date: string | null;
  status: string;
  method: string | null;
  student_id?: string | null;
  student_fee_id: string | null;
  activity_fee_id: string | null;
  transport_fee_id: string | null;
  meal_fee_id: string | null;
  event_fee_id: string | null;
  enrollment_fee_id: string | null;
  school_id: string | null;
  invoice_id?: string | null;
  has_credit_note?: boolean | null;
  credit_note_id?: string | null;
  credit_note_number?: string | null;
  credited_amount?: number | null;
  credited_at?: string | null;
};

type EnrichedPayment = PaymentRow & { label: string; studentLabel: string; invoice?: Tables<"invoices"> | null };

const PAY_SELECT =
  "id, amount_paid, payment_date, status, method, student_id, student_fee_id, activity_fee_id, transport_fee_id, meal_fee_id, event_fee_id, enrollment_fee_id, school_id, invoice_id, has_credit_note, credit_note_id, credit_note_number, credited_amount, credited_at";

async function loadChildFeeIds(childIds: string[]) {
  if (childIds.length === 0) {
    return {
      studentFeeIds: [] as string[],
      activityFeeIds: [] as string[],
      transportFeeIds: [] as string[],
      mealFeeIds: [] as string[],
      eventFeeIds: [] as string[],
      enrollmentFeeIds: [] as string[],
    };
  }

  const [sf, af, tf, mf, ef, enf] = await Promise.all([
    supabase.from("student_fees").select("id").in("student_id", childIds),
    supabase.from("activity_fees").select("id").in("student_id", childIds),
    supabase.from("transport_fees").select("id").in("student_id", childIds),
    supabase.from("meal_fees").select("id").in("student_id", childIds),
    supabase.from("event_fees").select("id").in("student_id", childIds),
    supabase.from("enrollment_fees").select("id").in("student_id", childIds),
  ]);

  return {
    studentFeeIds: ((sf.data ?? []) as { id: string }[]).map((r) => r.id),
    activityFeeIds: ((af.data ?? []) as { id: string }[]).map((r) => r.id),
    transportFeeIds: ((tf.data ?? []) as { id: string }[]).map((r) => r.id),
    mealFeeIds: ((mf.data ?? []) as { id: string }[]).map((r) => r.id),
    eventFeeIds: ((ef.data ?? []) as { id: string }[]).map((r) => r.id),
    enrollmentFeeIds: ((enf.data ?? []) as { id: string }[]).map((r) => r.id),
  };
}

function paymentOrFilter(uid: string, childIds: string[], fees: Awaited<ReturnType<typeof loadChildFeeIds>>) {
  const parts = [`submitted_by.eq.${uid}`];
  if (childIds.length) parts.push(`student_id.in.(${childIds.join(",")})`);
  if (fees.studentFeeIds.length) parts.push(`student_fee_id.in.(${fees.studentFeeIds.join(",")})`);
  if (fees.activityFeeIds.length) parts.push(`activity_fee_id.in.(${fees.activityFeeIds.join(",")})`);
  if (fees.transportFeeIds.length) parts.push(`transport_fee_id.in.(${fees.transportFeeIds.join(",")})`);
  if (fees.mealFeeIds.length) parts.push(`meal_fee_id.in.(${fees.mealFeeIds.join(",")})`);
  if (fees.eventFeeIds.length) parts.push(`event_fee_id.in.(${fees.eventFeeIds.join(",")})`);
  if (fees.enrollmentFeeIds.length) parts.push(`enrollment_fee_id.in.(${fees.enrollmentFeeIds.join(",")})`);
  return parts.join(",");
}

async function enrichPaymentLabels(rows: PaymentRow[]): Promise<EnrichedPayment[]> {
  const sfIds = rows.map((r) => r.student_fee_id).filter(Boolean) as string[];
  const afIds = rows.map((r) => r.activity_fee_id).filter(Boolean) as string[];
  const tfIds = rows.map((r) => r.transport_fee_id).filter(Boolean) as string[];
  const mfIds = rows.map((r) => r.meal_fee_id).filter(Boolean) as string[];
  const evIds = rows.map((r) => r.event_fee_id).filter(Boolean) as string[];
  const efIds = rows.map((r) => r.enrollment_fee_id).filter(Boolean) as string[];

  const [sfData, afData, tfData, mfData, evData, efData] = await Promise.all([
    sfIds.length
      ? supabase
          .from("student_fees")
          .select("id, student:students(full_name)")
          .in("id", sfIds)
      : Promise.resolve({ data: [] as { id: string; student: { full_name: string } | null }[] }),
    afIds.length
      ? supabase
          .from("activity_fees")
          .select("id, student:students(full_name), activity:extracurricular_activities(name)")
          .in("id", afIds)
      : Promise.resolve({ data: [] as { id: string; student: { full_name: string } | null; activity: { name: string } | null }[] }),
    tfIds.length
      ? supabase
          .from("transport_fees")
          .select("id, student:students(full_name), route:transport_routes(name)")
          .in("id", tfIds)
      : Promise.resolve({ data: [] as { id: string; student: { full_name: string } | null; route: { name: string } | null }[] }),
    mfIds.length
      ? supabase
          .from("meal_fees")
          .select("id, student:students(full_name), meal_program:meal_programs(name)")
          .in("id", mfIds)
      : Promise.resolve({ data: [] as { id: string; student: { full_name: string } | null; meal_program: { name: string } | null }[] }),
    evIds.length
      ? supabase
          .from("event_fees")
          .select("id, student:students(full_name), event:events(title)")
          .in("id", evIds)
      : Promise.resolve({ data: [] as { id: string; student: { full_name: string } | null; event: { title: string } | null }[] }),
    efIds.length
      ? supabase
          .from("enrollment_fees")
          .select("id, student:students(full_name), fee_type")
          .in("id", efIds)
      : Promise.resolve({ data: [] as { id: string; student: { full_name: string } | null; fee_type: string | null }[] }),
  ]);

  const sfMap = new Map<string, string>();
  ((sfData as { data: { id: string; student: { full_name: string } | null }[] | null }).data ?? []).forEach((r) =>
    sfMap.set(r.id, r.student?.full_name ?? ""),
  );

  const afMap = new Map<string, { s: string; l: string }>();
  (
    (
      afData as {
        data: {
          id: string;
          student: { full_name: string } | null;
          activity: { name: string } | null;
        }[];
      }
    ).data ?? []
  ).forEach((r) =>
    afMap.set(r.id, { s: r.student?.full_name ?? "", l: r.activity?.name ?? "Atividade" }),
  );

  const tfMap = new Map<string, { s: string; l: string }>();
  (
    (
      tfData as {
        data: {
          id: string;
          student: { full_name: string } | null;
          route: { name: string } | null;
        }[];
      }
    ).data ?? []
  ).forEach((r) =>
    tfMap.set(r.id, { s: r.student?.full_name ?? "", l: r.route?.name ?? "Transporte" }),
  );

  const mfMap = new Map<string, { s: string; l: string }>();
  (
    (
      mfData as {
        data: {
          id: string;
          student: { full_name: string } | null;
          meal_program: { name: string } | null;
        }[];
      }
    ).data ?? []
  ).forEach((r) =>
    mfMap.set(r.id, { s: r.student?.full_name ?? "", l: r.meal_program?.name ?? "Refeições" }),
  );

  const evMap = new Map<string, { s: string; l: string }>();
  (
    (
      evData as {
        data: {
          id: string;
          student: { full_name: string } | null;
          event: { title: string } | null;
        }[];
      }
    ).data ?? []
  ).forEach((r) =>
    evMap.set(r.id, { s: r.student?.full_name ?? "", l: r.event?.title ?? "Evento" }),
  );

  const efMap = new Map<string, { s: string; l: string }>();
  (
    (
      efData as {
        data: {
          id: string;
          student: { full_name: string } | null;
          fee_type: string | null;
        }[];
      }
    ).data ?? []
  ).forEach((r) =>
    efMap.set(r.id, {
      s: r.student?.full_name ?? "",
      l: r.fee_type === "RENEWAL" ? "Renovação matrícula" : "Matrícula",
    }),
  );

  return rows.map((p) => {
    let label = "Pagamento";
    let studentLabel = "";

    if (p.student_fee_id) {
      label = "Propina";
      studentLabel = sfMap.get(p.student_fee_id) ?? "";
    } else if (p.activity_fee_id) {
      const x = afMap.get(p.activity_fee_id);
      label = x?.l ?? "Atividade extracurricular";
      studentLabel = x?.s ?? "";
    } else if (p.transport_fee_id) {
      const x = tfMap.get(p.transport_fee_id);
      label = x ? `Transporte (${x.l})` : "Transporte";
      studentLabel = x?.s ?? "";
    } else if (p.meal_fee_id) {
      const x = mfMap.get(p.meal_fee_id);
      label = x ? `Refeições (${x.l})` : "Refeições";
      studentLabel = x?.s ?? "";
    } else if (p.event_fee_id) {
      const x = evMap.get(p.event_fee_id);
      label = x?.l ?? "Evento";
      studentLabel = x?.s ?? "";
    } else if (p.enrollment_fee_id) {
      const x = efMap.get(p.enrollment_fee_id);
      label = x?.l ?? "Matrícula";
      studentLabel = x?.s ?? "";
    }

    return { ...p, label, studentLabel };
  });
}

const HistoricoPagamentosEncarregado = () => {
  const navigate = useNavigate();
  const { isParent, allChildIds, loading: parentLoading } = useParentChildren();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<EnrichedPayment[]>([]);
  const [invoiceByPayment, setInvoiceByPayment] = useState<Map<string, Tables<"invoices">>>(new Map());
  const [pdfLoadingPaymentId, setPdfLoadingPaymentId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const uid = user?.id;
    if (!uid) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);

    const fees = await loadChildFeeIds(allChildIds);
    const { data: pays, error } = await supabase
      .from("payments")
      .select(PAY_SELECT)
      .or(paymentOrFilter(uid, allChildIds, fees))
      .order("payment_date", { ascending: false });

    if (error) {
      toast({ title: "Erro ao carregar histórico", description: error.message, variant: "destructive" });
      setRows([]);
      setLoading(false);
      return;
    }

    const list = ((pays ?? []) as PaymentRow[]).filter((p) => p.status === "validado");
    const enriched = await enrichPaymentLabels(list);

    const pids = enriched.map((p) => p.id);
    const invoiceIdsFromPayments = enriched.map((p) => p.invoice_id).filter(Boolean) as string[];
    const invMapById = new Map<string, Tables<"invoices">>();
    const map = new Map<string, Tables<"invoices">>();

    const invoiceQueries = [];
    if (pids.length > 0) {
      invoiceQueries.push(supabase.from("invoices").select("*").in("payment_id", pids));
    }
    if (invoiceIdsFromPayments.length > 0) {
      invoiceQueries.push(supabase.from("invoices").select("*").in("id", invoiceIdsFromPayments));
    }
    if (allChildIds.length > 0) {
      invoiceQueries.push(supabase.from("invoices").select("*").in("student_id", allChildIds));
    }

    const invoiceResults = invoiceQueries.length ? await Promise.all(invoiceQueries) : [];
    for (const result of invoiceResults) {
      ((result.data ?? []) as Tables<"invoices">[]).forEach((inv) => {
        const docType = String((inv as { doc_type?: string | null }).doc_type ?? "FT").toUpperCase();
        if (docType === "NC") return;
        invMapById.set(inv.id, inv);
        if (inv.payment_id) map.set(inv.payment_id, inv);
      });
    }

    const missingPublicIds = Array.from(
      new Set(
        enriched
          .map((p) => p.invoice_id)
          .filter((id): id is string => !!id && !invMapById.has(id)),
      ),
    );
    if (missingPublicIds.length > 0) {
      const publicRows = await Promise.all(
        missingPublicIds.map(async (invoiceId) => {
          const { data } = await supabase.rpc("get_public_invoice", { p_invoice_id: invoiceId });
          return data as {
            id?: string;
            document_number?: string;
            invoice_date?: string;
            gross_total?: number;
            line_description?: string | null;
            school?: { name?: string | null } | null;
          } | null;
        }),
      );
      publicRows.forEach((row, index) => {
        const invoiceId = missingPublicIds[index];
        if (!row?.id && !invoiceId) return;
        const stub = {
          id: row?.id || invoiceId,
          document_number: row?.document_number || "FT",
          invoice_date: row?.invoice_date || "",
          gross_total: Number(row?.gross_total) || 0,
          line_description: row?.line_description || "",
          school_id: "",
          student_id: null,
          payment_id: null,
        } as Tables<"invoices">;
        invMapById.set(stub.id, stub);
      });
    }

    for (const payment of enriched) {
      if (payment.invoice_id && invMapById.has(payment.invoice_id)) {
        map.set(payment.id, invMapById.get(payment.invoice_id)!);
      } else if (payment.invoice_id) {
        map.set(payment.id, {
          id: payment.invoice_id,
          document_number: "FT",
        } as Tables<"invoices">);
      }
    }

    const usedInvoiceIds = new Set(Array.from(map.values()).map((inv) => inv.id));
    const studentNameById = new Map<string, string>();
    if (allChildIds.length) {
      const { data: students } = await supabase.from("students").select("id, full_name").in("id", allChildIds);
      ((students ?? []) as { id: string; full_name: string }[]).forEach((s) => studentNameById.set(s.id, s.full_name));
    }

    const labeled = enriched.map((p) => {
      const inv = map.get(p.id);
      let label = p.label;
      let studentLabel = p.studentLabel || (p.student_id ? studentNameById.get(p.student_id) ?? "" : "");
      if ((!label || label === "Pagamento") && inv?.line_description) {
        const desc = inv.line_description;
        if (/propina/i.test(desc)) label = "Propina";
        else if (/refei/i.test(desc)) label = "Refeições";
        else if (/transport/i.test(desc)) label = "Transporte";
        else if (/matr[ií]cula|renova/i.test(desc)) label = "Matrícula";
        else if (/evento/i.test(desc)) label = "Evento";
        else label = desc.split("|")[0]?.split(":")[0]?.trim() || label;
      }
      return { ...p, label, studentLabel };
    });

    const invoiceOnlyRows: EnrichedPayment[] = [];
    for (const inv of invMapById.values()) {
      if (usedInvoiceIds.has(inv.id)) continue;
      invoiceOnlyRows.push({
        id: `inv-${inv.id}`,
        amount_paid: Number(inv.gross_total) || 0,
        payment_date: inv.invoice_date,
        status: "validado",
        method: null,
        student_fee_id: null,
        activity_fee_id: null,
        transport_fee_id: null,
        meal_fee_id: null,
        event_fee_id: null,
        enrollment_fee_id: null,
        school_id: inv.school_id,
        student_id: inv.student_id,
        invoice_id: inv.id,
        label: inv.line_description?.trim() || "Fatura",
        studentLabel: (inv.student_id && studentNameById.get(inv.student_id)) || "",
        invoice: inv,
      });
      map.set(`inv-${inv.id}`, inv);
    }

    const merged = [...labeled, ...invoiceOnlyRows].sort((a, b) => {
      const da = a.payment_date ? new Date(a.payment_date).getTime() : 0;
      const db = b.payment_date ? new Date(b.payment_date).getTime() : 0;
      return db - da;
    });

    setRows(merged);
    setInvoiceByPayment(map);
    setLoading(false);
  }, [allChildIds]);

  useEffect(() => {
    if (!parentLoading && isParent) void load();
  }, [parentLoading, isParent, load]);

  const handlePdf = async (p: EnrichedPayment) => {
    const inv = invoiceByPayment.get(p.id) ?? p.invoice ?? null;
    const invoiceId = inv?.id || p.invoice_id;
    if (!invoiceId) {
      toast({
        title: "Fatura ainda não disponível",
        description: "A escola pode emitir documento oficial após registar esta cobrança no sistema fiscal.",
        variant: "destructive",
      });
      return;
    }

    setPdfLoadingPaymentId(p.id);
    try {
      if (shouldOpenInvoiceInAppView()) {
        navigate(guardianInvoiceViewPath(invoiceId, "/propinas/historico"));
        return;
      }
      await openFiscalInvoiceForGuardian(invoiceId);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: "Erro ao gerar PDF", description: msg, variant: "destructive" });
    } finally {
      setPdfLoadingPaymentId(null);
    }
  };

  if (parentLoading) {
    return (
      <div className="flex h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isParent) {
    return <Navigate to="/financas" replace />;
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/propinas" className="gap-2">
            <ArrowLeft className="h-4 w-4" /> Voltar a Propinas
          </Link>
        </Button>
      </div>

      <div>
        <h1 className="text-2xl font-bold tracking-tight">Histórico de faturas</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Faturas de propinas, actividades, transportes, refeições, matrículas e eventos. Pode abrir o PDF quando o documento fiscal já existir.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Documentos emitidos</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Ainda não existem faturas para os seus educandos.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-2">Data</th>
                    <th className="py-2 pr-2">Tipo</th>
                    <th className="py-2 pr-2">Educando</th>
                    <th className="py-2 pr-2 text-right">Valor</th>
                    <th className="py-2 text-right">Fatura</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const inv = invoiceByPayment.get(p.id) ?? p.invoice ?? null;
                    const hasDoc = !!(inv?.id || p.invoice_id);
                    const pdfBusy = pdfLoadingPaymentId === p.id;
                    return (
                      <tr key={p.id} className="border-b border-border/70">
                        <td className="py-3 pr-2">
                          {p.payment_date ? new Date(p.payment_date).toLocaleDateString("pt-PT") : "—"}
                        </td>
                        <td className="py-3 pr-2">
                          <div className="flex flex-col gap-1 items-start">
                            <span className="font-medium">{p.label}</span>
                            {inv?.document_number ? (
                              <span className="font-mono text-xs text-muted-foreground">{inv.document_number}</span>
                            ) : null}
                            {p.has_credit_note && (
                              <CreditNoteBadge
                                creditNoteId={p.credit_note_id}
                                creditNoteNumber={p.credit_note_number}
                                creditedAmount={p.credited_amount}
                                creditedAt={p.credited_at}
                                isFullCredit={Number(p.credited_amount || 0) >= Number(p.amount_paid || 0)}
                              />
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-2">{p.studentLabel || "—"}</td>
                        <td className="py-3 pr-2 text-right">
                          <CreditNoteAmountDisplay
                            originalAmount={Number(p.amount_paid)}
                            hasCreditNote={!!p.has_credit_note}
                            creditNoteNumber={p.credit_note_number}
                            creditedAmount={p.credited_amount}
                            isFullCredit={Number(p.credited_amount || 0) >= Number(p.amount_paid || 0)}
                          />
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="gap-1"
                            onClick={() => void handlePdf(p)}
                            disabled={!hasDoc || pdfBusy}
                            title={
                              hasDoc
                                ? "Ver fatura"
                                : "Ainda não existe documento fiscal para este pagamento."
                            }
                          >
                            {pdfBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ExternalLink className="h-3.5 w-3.5" />
                            )}
                            Ver fatura
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default HistoricoPagamentosEncarregado;

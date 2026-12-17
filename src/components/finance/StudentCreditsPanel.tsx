import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  Search,
  Wallet,
} from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { useClientPagination } from "@/hooks/useClientPagination";
import { ListPaginationFooter } from "@/components/shared/ListPaginationFooter";
import {
  listStudentCreditLedger,
  listStudentsWithCredit,
  STUDENT_CREDIT_REASON_LABELS,
  type StudentCreditLedgerEntry,
  type StudentWithCredit,
} from "@/lib/fiscal/studentCreditService";
import { cn } from "@/lib/utils";

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: "AOA",
    maximumFractionDigits: 2,
  }).format(n || 0);

const fmtDateTime = (iso: string) => {
  try {
    return new Date(iso).toLocaleString("pt-PT", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

function reasonLabel(reason: string) {
  return STUDENT_CREDIT_REASON_LABELS[reason] || reason;
}

export function StudentCreditsPanel({ schoolId }: { schoolId: string | null }) {
  const [rows, setRows] = useState<StudentWithCredit[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [ledgerByStudent, setLedgerByStudent] = useState<
    Record<string, StudentCreditLedgerEntry[]>
  >({});
  const [ledgerLoadingId, setLedgerLoadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const res = await listStudentsWithCredit(schoolId);
    setLoading(false);
    if (!res.ok) {
      toast({ title: "Erro a carregar créditos", description: res.error, variant: "destructive" });
      setRows([]);
      return;
    }
    setRows(res.rows);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) ||
        (r.classroom?.name || "").toLowerCase().includes(q),
    );
  }, [rows, search]);

  const creditsPage = useClientPagination(filtered, `credits|${schoolId ?? ""}|${search}`);

  const totals = useMemo(() => {
    const balance = rows.reduce((s, r) => s + (Number(r.credit_balance) || 0), 0);
    return { count: rows.length, balance };
  }, [rows]);

  const toggleExpand = async (studentId: string) => {
    if (expandedId === studentId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(studentId);
    if (!schoolId || ledgerByStudent[studentId]) return;
    setLedgerLoadingId(studentId);
    const res = await listStudentCreditLedger(schoolId, studentId);
    setLedgerLoadingId(null);
    if (!res.ok) {
      toast({ title: "Erro a carregar extrato", description: res.error, variant: "destructive" });
      return;
    }
    setLedgerByStudent((prev) => ({ ...prev, [studentId]: res.rows }));
  };

  if (!schoolId) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          A carregar escola…
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Saldo total disponível</p>
              <p className="text-lg font-semibold tabular-nums">{fmtAOA(totals.balance)}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <span className="text-sm font-bold">{totals.count}</span>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Alunos com crédito</p>
              <p className="text-lg font-semibold tabular-nums">{totals.count}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Pesquisar aluno ou turma…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button type="button" variant="outline" size="icon" onClick={() => void load()} disabled={loading} title="Atualizar">
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </Button>
      </div>

      {loading && rows.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> A carregar créditos…
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            {rows.length === 0
              ? "Nenhum aluno com crédito disponível de momento."
              : "Nenhum resultado para a pesquisa."}
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <div className="hidden grid-cols-[1fr_auto_auto] gap-3 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground sm:grid">
            <span>Aluno</span>
            <span className="text-right">Saldo</span>
            <span className="w-8" />
          </div>
          <ul className="divide-y">
            {creditsPage.paged.map((student) => {
              const open = expandedId === student.id;
              const ledger = ledgerByStudent[student.id];
              const ledgerBusy = ledgerLoadingId === student.id;
              return (
                <li key={student.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
                    onClick={() => void toggleExpand(student.id)}
                  >
                    <span className="text-muted-foreground">
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{student.full_name}</p>
                      {student.classroom?.name && (
                        <p className="truncate text-xs text-muted-foreground">{student.classroom.name}</p>
                      )}
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {fmtAOA(student.credit_balance)}
                    </span>
                  </button>

                  {open && (
                    <div className="border-t bg-muted/20 px-4 py-3">
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Histórico de movimentos
                      </p>
                      {ledgerBusy ? (
                        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" /> A carregar extrato…
                        </div>
                      ) : !ledger?.length ? (
                        <p className="py-3 text-sm text-muted-foreground">Sem movimentos registados.</p>
                      ) : (
                        <ul className="space-y-2">
                          {ledger.map((entry) => {
                            const isCredit = entry.direction === "credit";
                            return (
                              <li
                                key={entry.id}
                                className="flex flex-wrap items-start justify-between gap-2 rounded-md border bg-background px-3 py-2 text-sm"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant={isCredit ? "default" : "secondary"}>
                                      {isCredit ? "Crédito" : "Débito"}
                                    </Badge>
                                    <span className="font-medium">{reasonLabel(entry.reason)}</span>
                                  </div>
                                  {entry.notes && (
                                    <p className="text-xs text-muted-foreground">{entry.notes}</p>
                                  )}
                                  <p className="text-xs text-muted-foreground">{fmtDateTime(entry.created_at)}</p>
                                </div>
                                <span
                                  className={cn(
                                    "shrink-0 font-semibold tabular-nums",
                                    isCredit
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : "text-foreground",
                                  )}
                                >
                                  {isCredit ? "+" : "−"}
                                  {fmtAOA(entry.amount)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <ListPaginationFooter
            pageFrom={creditsPage.pageFrom}
            pageTo={creditsPage.pageTo}
            total={filtered.length}
            currentPage={creditsPage.page}
            totalPages={creditsPage.totalPages}
            onPrev={creditsPage.goPrev}
            onNext={creditsPage.goNext}
            canPrev={creditsPage.canPrev}
            canNext={creditsPage.canNext}
          />
        </div>
      )}
    </div>
  );
}

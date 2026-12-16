import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Plus, Star, Ban, RefreshCw } from "lucide-react";
import { FiscalSeriesService } from "@/lib/fiscal/services/fiscalSeriesService";
import type { FiscalDocType } from "@/lib/fiscal/types";

type SeriesRow = {
  id: string;
  series_code: string;
  document_type: string;
  fiscal_year: number;
  description: string | null;
  current_number: number;
  starting_number: number;
  documents_emitted_count: number;
  is_default: boolean;
  is_active: boolean;
  is_closed: boolean;
  agt_series_code: string | null;
  agt_synced_at: string | null;
};

const DOC_TYPES = ["FT", "FR", "RC", "NC", "ND", "RE", "FA"] as const;

type Props = {
  schoolId: string;
};

export function FiscalSeriesPanel({ schoolId }: Props) {
  const { t } = useTranslation("pages", { keyPrefix: "definicoes.fiscal_series" });
  const yearNow = new Date().getFullYear();
  const [rows, setRows] = useState<SeriesRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    series_code: `FR${yearNow}`,
    document_type: "FR",
    fiscal_year: String(yearNow),
    description: "",
    set_default: false,
    starting_number: "1",
  });

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from("fiscal_series")
      .select(
        "id, series_code, document_type, fiscal_year, description, current_number, starting_number, documents_emitted_count, is_default, is_active, is_closed, agt_series_code, agt_synced_at",
      )
      .eq("school_id", schoolId)
      .order("fiscal_year", { ascending: false })
      .order("document_type")
      .order("series_code");
    setLoading(false);
    if (error) {
      toast({ title: t("toast_load_error"), description: error.message, variant: "destructive" });
      setRows([]);
      return;
    }
    setRows((data as SeriesRow[]) ?? []);
  }, [schoolId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(() => rows, [rows]);

  const ensureYear = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("ensure_default_fiscal_series" as never, {
      _school_id: schoolId,
      _fiscal_year: yearNow,
    } as never);
    setBusy(false);
    if (error) {
      toast({ title: t("toast_ensure_error"), description: error.message, variant: "destructive" });
      return;
    }
    const created = (data as { created?: number } | null)?.created ?? 0;
    toast({
      title: t("toast_ensure_ok"),
      description: t("toast_ensure_desc", { year: yearNow, created }),
    });
    void load();
  };

  const createSeries = async () => {
    const code = form.series_code.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,15}$/.test(code)) {
      toast({ title: t("toast_code_invalid"), variant: "destructive" });
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("create_fiscal_series" as never, {
      _school_id: schoolId,
      _series_code: code,
      _doc_type: form.document_type,
      _fiscal_year: Number(form.fiscal_year) || yearNow,
      _description: form.description.trim() || null,
      _set_default: form.set_default,
      _starting_number: Math.max(1, Number(form.starting_number) || 1),
    } as never);
    setBusy(false);
    if (error) {
      toast({ title: t("toast_create_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: t("toast_create_ok") });
    setForm((f) => ({
      ...f,
      description: "",
      set_default: false,
      series_code: `${f.document_type}${f.fiscal_year || yearNow}`,
    }));
    void load();
  };

  const setDefault = async (id: string) => {
    setBusy(true);
    const { error } = await supabase.rpc("set_fiscal_series_default" as never, { _series_id: id } as never);
    setBusy(false);
    if (error) {
      toast({ title: t("toast_default_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: t("toast_default_ok") });
    void load();
  };

  const closeSeries = async (id: string) => {
    if (!window.confirm(t("confirm_close"))) return;
    setBusy(true);
    const { error } = await supabase.rpc("close_fiscal_series" as never, { _series_id: id } as never);
    setBusy(false);
    if (error) {
      toast({ title: t("toast_close_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: t("toast_close_ok") });
    void load();
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between space-y-0">
        <div>
          <CardTitle className="text-lg">{t("title")}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Button type="button" variant="outline" className="gap-2 shrink-0" disabled={busy} onClick={() => void ensureYear()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {t("btn_ensure_year", { year: yearNow })}
        </Button>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="rounded-xl border border-border p-4 space-y-3">
          <p className="text-sm font-medium">{t("create_title")}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="grid gap-1.5">
              <Label>{t("label_type")}</Label>
              <Select
                value={form.document_type}
                onValueChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    document_type: v,
                    series_code: `${v}${f.fiscal_year || yearNow}`,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DOC_TYPES.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>{t("label_code")}</Label>
              <Input
                value={form.series_code}
                onChange={(e) => setForm((f) => ({ ...f, series_code: e.target.value.toUpperCase() }))}
                placeholder={`FR${yearNow}`}
                maxLength={15}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>{t("label_year")}</Label>
              <Input
                type="number"
                value={form.fiscal_year}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    fiscal_year: e.target.value,
                    series_code: `${f.document_type}${e.target.value || yearNow}`,
                  }))
                }
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label>{t("label_description")}</Label>
              <Input
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder={t("placeholder_description")}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>{t("label_starting")}</Label>
              <Input
                type="number"
                min={1}
                value={form.starting_number}
                onChange={(e) => setForm((f) => ({ ...f, starting_number: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={form.set_default}
                onCheckedChange={(v) => setForm((f) => ({ ...f, set_default: v === true }))}
              />
              {t("label_set_default")}
            </label>
            <Button type="button" className="gap-2" disabled={busy} onClick={() => void createSeries()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t("btn_create")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("preview_number", {
              sample: FiscalSeriesService.formatDocumentNumber(
                form.document_type as FiscalDocType,
                form.series_code.trim().toUpperCase() || `FR${yearNow}`,
                Math.max(1, Number(form.starting_number) || 1),
              ),
            })}
          </p>
        </div>

        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("col_type")}</TableHead>
                  <TableHead>{t("col_code")}</TableHead>
                  <TableHead>{t("col_year")}</TableHead>
                  <TableHead>{t("col_current")}</TableHead>
                  <TableHead>{t("col_status")}</TableHead>
                  <TableHead>{t("col_agt")}</TableHead>
                  <TableHead className="text-right">{t("col_actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                      {t("empty")}
                    </TableCell>
                  </TableRow>
                ) : (
                  sorted.map((r) => {
                    const locked = r.documents_emitted_count > 0;
                    const sample = FiscalSeriesService.formatDocumentNumber(
                      r.document_type as FiscalDocType,
                      r.series_code,
                      Math.max(r.current_number, r.starting_number),
                    );
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">{r.document_type}</TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono text-sm">{r.series_code}</span>
                            {r.description && (
                              <span className="text-xs text-muted-foreground">{r.description}</span>
                            )}
                            <span className="text-xs text-muted-foreground">{sample}</span>
                          </div>
                        </TableCell>
                        <TableCell>{r.fiscal_year}</TableCell>
                        <TableCell>
                          {r.current_number}
                          {locked && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              ({r.documents_emitted_count})
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {r.is_default && r.is_active && (
                              <Badge variant="default">{t("badge_default")}</Badge>
                            )}
                            {r.is_closed ? (
                              <Badge variant="secondary">{t("badge_closed")}</Badge>
                            ) : r.is_active ? (
                              <Badge variant="outline">{t("badge_active")}</Badge>
                            ) : (
                              <Badge variant="secondary">{t("badge_inactive")}</Badge>
                            )}
                            {locked && <Badge variant="outline">{t("badge_locked")}</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {r.agt_series_code ? (
                            <span className="font-mono">{r.agt_series_code}</span>
                          ) : (
                            t("agt_none")
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {!r.is_default && r.is_active && !r.is_closed && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="gap-1"
                                disabled={busy}
                                onClick={() => void setDefault(r.id)}
                              >
                                <Star className="h-3.5 w-3.5" />
                                {t("btn_default")}
                              </Button>
                            )}
                            {!r.is_closed && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="gap-1 text-destructive"
                                disabled={busy}
                                onClick={() => void closeSeries(r.id)}
                              >
                                <Ban className="h-3.5 w-3.5" />
                                {t("btn_close")}
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

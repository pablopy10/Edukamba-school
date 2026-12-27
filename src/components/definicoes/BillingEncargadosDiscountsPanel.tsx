import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { intlLocaleTagFromLng } from "@/lib/intlLocale";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Plus, Pencil, Trash2 } from "lucide-react";
import { useAcademicYear } from "@/context/AcademicYearContext";
import { useUserRole } from "@/hooks/useUserRole";
import { canValidateSchoolPaymentProofs, isSchoolSettingsAdmin } from "@/lib/schoolStaffRoles";
import type { GuardianPaymentMode } from "@/lib/guardianPayment";
import { normalizeGuardianPaymentMode } from "@/lib/guardianPayment";

type FamilyRule = {
  id: string;
  sibling_position: number;
  discount_percentage: number;
  apply_to_tuition?: boolean | null;
  apply_to_enrollment?: boolean | null;
  apply_to_event?: boolean | null;
  apply_to_transport?: boolean | null;
  apply_to_meal?: boolean | null;
};

const defaultFamilyModules = {
  apply_to_tuition: true,
  apply_to_enrollment: false,
  apply_to_event: false,
  apply_to_transport: false,
  apply_to_meal: false,
};

type StudentDiscount = {
  id: string;
  student_id: string;
  academic_year_id: string | null;
  discount_percentage: number | null;
  discount_fixed_amount: number | null;
  reason: string | null;
  is_active: boolean;
  student?: { full_name: string };
};

type StudentLite = { id: string; full_name: string };

const fmtAOA = (n: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "AOA", maximumFractionDigits: 0 }).format(n || 0);

/** Cobrança aos encarregados (app) + descontos por familiar e por aluno — migrado de Pagamentos. */
export function BillingEncargadosDiscountsPanel({ schoolId }: { schoolId: string | null }) {
  const { t: tr, i18n } = useTranslation("pages", { keyPrefix: "definicoes" });
  const fmtAOA = (n: number) =>
    new Intl.NumberFormat(intlLocaleTagFromLng(i18n.language), {
      style: "currency",
      currency: "AOA",
      maximumFractionDigits: 0,
    }).format(n || 0);
  const { role } = useUserRole();
  const { selectedYearId } = useAcademicYear();
  const canEditSchoolPaymentPrefs = canValidateSchoolPaymentProofs(role) || isSchoolSettingsAdmin(role);

  const [guardianPaymentMode, setGuardianPaymentMode] = useState<GuardianPaymentMode>("proof_attachment");
  const [bankIbanDraft, setBankIbanDraft] = useState("");
  const [savingPaymentPrefs, setSavingPaymentPrefs] = useState(false);

  const [familyRules, setFamilyRules] = useState<FamilyRule[]>([]);
  const [discounts, setDiscounts] = useState<StudentDiscount[]>([]);
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [loading, setLoading] = useState(false);

  const [familyDialog, setFamilyDialog] = useState(false);
  const [editingFamily, setEditingFamily] = useState<FamilyRule | null>(null);
  const [familyForm, setFamilyForm] = useState({
    sibling_position: "2",
    discount_percentage: "10",
    ...defaultFamilyModules,
  });
  const [deleteFamily, setDeleteFamily] = useState<string | null>(null);

  const [discountDialog, setDiscountDialog] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState<StudentDiscount | null>(null);
  const [discountForm, setDiscountForm] = useState({
    student_id: "",
    discount_percentage: "",
    discount_fixed_amount: "",
    reason: "",
  });
  const [deleteDiscount, setDeleteDiscount] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    const [{ data: payPrefsRow }, fRes, dRes, sRes] = await Promise.all([
      supabase.from("school_payment_prefs").select("guardian_payment_mode, bank_iban").eq("school_id", schoolId).maybeSingle(),
      supabase.from("family_discount_rules").select("*").eq("school_id", schoolId).order("sibling_position"),
      supabase.from("student_discounts").select("*, student:students(full_name)").eq("school_id", schoolId).order("created_at", { ascending: false }),
      supabase.from("students").select("id, full_name").eq("school_id", schoolId).order("full_name"),
    ]);
    setGuardianPaymentMode(normalizeGuardianPaymentMode(payPrefsRow?.guardian_payment_mode));
    setBankIbanDraft(payPrefsRow?.bank_iban ?? "");
    setFamilyRules((fRes.data ?? []) as FamilyRule[]);
    setDiscounts((dRes.data ?? []) as StudentDiscount[]);
    setStudents((sRes.data ?? []) as StudentLite[]);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSchoolPaymentPrefs = async () => {
    if (!schoolId || !canEditSchoolPaymentPrefs) return;
    setSavingPaymentPrefs(true);
    const { error } = await supabase.from("school_payment_prefs").upsert(
      {
        school_id: schoolId,
        guardian_payment_mode: guardianPaymentMode,
        bank_iban: bankIbanDraft.trim() || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "school_id" },
    );
    setSavingPaymentPrefs(false);
    if (error) {
      toast({ title: tr("toasts.billing_save_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: tr("toasts.billing_prefs_saved") });
  };

  const openNewFamily = () => {
    setEditingFamily(null);
    setFamilyForm({ sibling_position: "2", discount_percentage: "10", ...defaultFamilyModules });
    setFamilyDialog(true);
  };
  const openEditFamily = (f: FamilyRule) => {
    setEditingFamily(f);
    setFamilyForm({
      sibling_position: String(f.sibling_position),
      discount_percentage: String(f.discount_percentage),
      apply_to_tuition: f.apply_to_tuition ?? true,
      apply_to_enrollment: f.apply_to_enrollment ?? false,
      apply_to_event: f.apply_to_event ?? false,
      apply_to_transport: f.apply_to_transport ?? false,
      apply_to_meal: f.apply_to_meal ?? false,
    });
    setFamilyDialog(true);
  };
  const saveFamily = async () => {
    if (!schoolId) return;
    const modulesOn =
      familyForm.apply_to_tuition ||
      familyForm.apply_to_enrollment ||
      familyForm.apply_to_event ||
      familyForm.apply_to_transport ||
      familyForm.apply_to_meal;
    if (!modulesOn) {
      toast({ title: tr("billing.modules_required"), variant: "destructive" });
      return;
    }
    const payload = {
      school_id: schoolId,
      sibling_position: Math.max(2, Math.min(10, Number(familyForm.sibling_position) || 2)),
      discount_percentage: Math.max(0, Math.min(100, Number(familyForm.discount_percentage) || 0)),
      apply_to_tuition: familyForm.apply_to_tuition,
      apply_to_enrollment: familyForm.apply_to_enrollment,
      apply_to_event: familyForm.apply_to_event,
      apply_to_transport: familyForm.apply_to_transport,
      apply_to_meal: familyForm.apply_to_meal,
    };
    const { error } = editingFamily
      ? await supabase.from("family_discount_rules").update(payload).eq("id", editingFamily.id)
      : await supabase.from("family_discount_rules").insert(payload);
    if (error) {
      toast({ title: tr("toasts.billing_save_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: editingFamily ? tr("toasts.billing_rule_saved") : tr("toasts.billing_rule_created") });
    setFamilyDialog(false);
    void load();
  };

  const moduleBadges = (f: FamilyRule) => {
    const labels: string[] = [];
    if (f.apply_to_tuition ?? true) labels.push(tr("billing.module_tuition"));
    if (f.apply_to_enrollment) labels.push(tr("billing.module_enrollment"));
    if (f.apply_to_event) labels.push(tr("billing.module_event"));
    if (f.apply_to_transport) labels.push(tr("billing.module_transport"));
    if (f.apply_to_meal) labels.push(tr("billing.module_meal"));
    return labels;
  };
  const confirmDeleteFamily = async () => {
    if (!deleteFamily) return;
    const { error } = await supabase.from("family_discount_rules").delete().eq("id", deleteFamily);
    if (error) toast({ title: tr("toasts.billing_delete_error"), description: error.message, variant: "destructive" });
    else toast({ title: tr("toasts.billing_rule_deleted") });
    setDeleteFamily(null);
    void load();
  };

  const openNewDiscount = () => {
    setEditingDiscount(null);
    setDiscountForm({ student_id: "", discount_percentage: "", discount_fixed_amount: "", reason: "" });
    setDiscountDialog(true);
  };
  const openEditDiscount = (d: StudentDiscount) => {
    setEditingDiscount(d);
    setDiscountForm({
      student_id: d.student_id,
      discount_percentage: d.discount_percentage != null ? String(d.discount_percentage) : "",
      discount_fixed_amount: d.discount_fixed_amount != null ? String(d.discount_fixed_amount) : "",
      reason: d.reason ?? "",
    });
    setDiscountDialog(true);
  };
  const saveDiscount = async () => {
    if (!schoolId) return;
    if (!selectedYearId) {
      toast({
        title: tr("validation.year_required_discount"),
        description: tr("validation.year_required_discount_desc"),
        variant: "destructive",
      });
      return;
    }
    if (!discountForm.student_id) {
      toast({ title: tr("validation.student_required"), variant: "destructive" });
      return;
    }
    const pct = discountForm.discount_percentage ? Number(discountForm.discount_percentage) : null;
    const fixed = discountForm.discount_fixed_amount ? Number(discountForm.discount_fixed_amount) : null;
    if (pct == null && fixed == null) {
      toast({ title: tr("validation.discount_value_required"), variant: "destructive" });
      return;
    }
    const payload = {
      school_id: schoolId,
      student_id: discountForm.student_id,
      academic_year_id: selectedYearId,
      discount_percentage: pct,
      discount_fixed_amount: fixed,
      reason: discountForm.reason.trim() || null,
      is_active: true,
    };
    const { error } = editingDiscount
      ? await supabase.from("student_discounts").update(payload).eq("id", editingDiscount.id)
      : await supabase.from("student_discounts").insert(payload);
    if (error) {
      toast({ title: tr("toasts.billing_save_error"), description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: editingDiscount ? tr("toasts.billing_discount_saved") : tr("toasts.billing_discount_created") });
    setDiscountDialog(false);
    void load();
  };
  const confirmDeleteDiscount = async () => {
    if (!deleteDiscount) return;
    const { error } = await supabase.from("student_discounts").delete().eq("id", deleteDiscount);
    if (error) toast({ title: tr("toasts.billing_delete_error"), description: error.message, variant: "destructive" });
    else toast({ title: tr("toasts.billing_discount_removed") });
    setDeleteDiscount(null);
    void load();
  };

  if (!schoolId) return null;

  return (
    <div className="flex flex-col gap-6">
      {canEditSchoolPaymentPrefs && (
        <Card className="border-muted">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{tr("billing.panel_title")}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {tr("billing.panel_desc")}
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-end md:gap-x-4 lg:gap-x-6">
              <div className="flex min-w-[14rem] max-w-full flex-col gap-2 md:w-auto md:max-w-[20rem]">
                <Label htmlFor="def-pay-mode">{tr("billing.field_mode")}</Label>
                <Select value={guardianPaymentMode} onValueChange={(v) => setGuardianPaymentMode(v as GuardianPaymentMode)}>
                  <SelectTrigger id="def-pay-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="proof_attachment">
                      {tr("billing.mode_proof")}
                    </SelectItem>
                    <SelectItem value="in_person">
                      {tr("billing.mode_in_person")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2 md:min-w-[12rem]">
                <Label htmlFor="def-school-iban">{tr("billing.field_iban")}</Label>
                <Input
                  id="def-school-iban"
                  value={bankIbanDraft}
                  onChange={(e) => setBankIbanDraft(e.target.value)}
                  placeholder={tr("billing.iban_placeholder")}
                  disabled={guardianPaymentMode !== "proof_attachment"}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="h-10 w-full shrink-0 md:w-auto"
                onClick={() => void saveSchoolPaymentPrefs()}
                disabled={savingPaymentPrefs}
              >
                {savingPaymentPrefs ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {tr("billing.btn_save_prefs")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {tr("billing.iban_help")}
            </p>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="family" className="w-full">
        <TabsList>
          <TabsTrigger value="family">{tr("billing.tab_family")}</TabsTrigger>
          <TabsTrigger value="overrides">{tr("billing.tab_overrides")}</TabsTrigger>
        </TabsList>
        <TabsContent value="family" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{tr("billing.family_card_title")}</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  {tr("billing.family_card_desc")}
                </p>
              </div>
              <Button type="button" onClick={openNewFamily} size="sm" className="gap-2">
                <Plus className="h-4 w-4" /> {tr("billing.btn_new_rule")}
              </Button>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : familyRules.length === 0 ? (
                <p className="py-10 text-center text-muted-foreground">{tr("billing.family_empty")}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="px-2 py-2">{tr("billing.th_sibling_pos")}</th>
                        <th className="px-2 py-2">{tr("billing.th_discount")}</th>
                        <th className="px-2 py-2">{tr("billing.th_modules")}</th>
                        <th className="px-2 py-2 text-right">{tr("billing.th_actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {familyRules.map((f) => (
                        <tr key={f.id} className="border-b hover:bg-muted/30">
                          <td className="px-2 py-2 font-medium">{tr("billing.sibling_row", { n: f.sibling_position })}</td>
                          <td className="px-2 py-2">
                            <Badge variant="secondary">{f.discount_percentage}%</Badge>
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex flex-wrap gap-1">
                              {moduleBadges(f).map((label) => (
                                <Badge key={label} variant="outline" className="font-normal">
                                  {label}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right">
                            <Button size="icon" variant="ghost" type="button" onClick={() => openEditFamily(f)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button size="icon" variant="ghost" type="button" onClick={() => setDeleteFamily(f.id)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="overrides" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{tr("billing.overrides_title")}</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">{tr("billing.overrides_desc")}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {tr("billing.overrides_year_hint", { suffix: selectedYearId ? "" : tr("billing.overrides_year_none") })}
                </p>
              </div>
              <Button type="button" onClick={openNewDiscount} size="sm" className="gap-2" disabled={!selectedYearId}>
                <Plus className="h-4 w-4" /> {tr("billing.btn_new_discount")}
              </Button>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : discounts.length === 0 ? (
                <p className="py-10 text-center text-muted-foreground">{tr("billing.overrides_empty")}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="px-2 py-2">{tr("billing.th_student")}</th>
                        <th className="px-2 py-2">{tr("billing.th_discount")}</th>
                        <th className="px-2 py-2">{tr("billing.th_reason")}</th>
                        <th className="px-2 py-2 text-right">{tr("billing.th_actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {discounts.map((d) => (
                        <tr key={d.id} className="border-b hover:bg-muted/30">
                          <td className="px-2 py-2 font-medium">{d.student?.full_name ?? tr("shared.em_dash")}</td>
                          <td className="px-2 py-2">
                            {d.discount_percentage != null ? `${d.discount_percentage}%` : null}
                            {d.discount_fixed_amount != null ? fmtAOA(Number(d.discount_fixed_amount)) : null}
                          </td>
                          <td className="px-2 py-2 text-muted-foreground">{d.reason ?? tr("shared.em_dash")}</td>
                          <td className="px-2 py-2 text-right">
                            <Button size="icon" variant="ghost" type="button" onClick={() => openEditDiscount(d)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button size="icon" variant="ghost" type="button" onClick={() => setDeleteDiscount(d.id)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={familyDialog} onOpenChange={setFamilyDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingFamily ? tr("billing.dialog_family_edit") : tr("billing.dialog_family_new")}</DialogTitle>
            <DialogDescription>{tr("billing.dialog_family_desc")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>{tr("billing.field_from_sibling")}</Label>
              <Input
                type="number"
                min={2}
                max={10}
                value={familyForm.sibling_position}
                onChange={(e) => setFamilyForm({ ...familyForm, sibling_position: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                {tr("billing.field_from_sibling_help")}
              </p>
            </div>
            <div className="grid gap-2">
              <Label>{tr("billing.field_discount_pct")}</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={familyForm.discount_percentage}
                onChange={(e) => setFamilyForm({ ...familyForm, discount_percentage: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label>{tr("billing.modules_label")}</Label>
              <div className="space-y-2 rounded-lg border border-border p-3">
                {(
                  [
                    ["apply_to_tuition", "module_tuition"],
                    ["apply_to_enrollment", "module_enrollment"],
                    ["apply_to_event", "module_event"],
                    ["apply_to_transport", "module_transport"],
                    ["apply_to_meal", "module_meal"],
                  ] as const
                ).map(([key, labelKey]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={familyForm[key]}
                      onCheckedChange={(v) => setFamilyForm((f) => ({ ...f, [key]: v === true }))}
                    />
                    <span>{tr(`billing.${labelKey}`)}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setFamilyDialog(false)}>
              {tr("shared.cancel")}
            </Button>
            <Button type="button" onClick={() => void saveFamily()}>
              {tr("shared.guardar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={discountDialog} onOpenChange={setDiscountDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingDiscount ? tr("billing.dialog_discount_edit") : tr("billing.dialog_discount_new")}</DialogTitle>
            <DialogDescription>{tr("billing.dialog_discount_desc")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>{tr("billing.field_student")}</Label>
              <Select
                value={discountForm.student_id}
                onValueChange={(v) => setDiscountForm({ ...discountForm, student_id: v })}
                disabled={!!editingDiscount}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tr("billing.select_student")} />
                </SelectTrigger>
                <SelectContent>
                  {students.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>{tr("billing.field_discount_pct_short")}</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={discountForm.discount_percentage}
                  onChange={(e) =>
                    setDiscountForm({
                      ...discountForm,
                      discount_percentage: e.target.value,
                      discount_fixed_amount: "",
                    })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label>{tr("billing.field_fixed_amount")}</Label>
                <Input
                  type="number"
                  min={0}
                  value={discountForm.discount_fixed_amount}
                  onChange={(e) =>
                    setDiscountForm({
                      ...discountForm,
                      discount_fixed_amount: e.target.value,
                      discount_percentage: "",
                    })
                  }
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>{tr("billing.th_reason")}</Label>
              <Input
                value={discountForm.reason}
                onChange={(e) => setDiscountForm({ ...discountForm, reason: e.target.value })}
                placeholder={tr("billing.reason_placeholder")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setDiscountDialog(false)}>
              {tr("shared.cancel")}
            </Button>
            <Button type="button" onClick={() => void saveDiscount()}>
              {tr("shared.guardar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteFamily} onOpenChange={(o) => !o && setDeleteFamily(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("billing.confirm_delete_rule_title")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("billing.confirm_delete_rule_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("shared.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDeleteFamily()}>{tr("billing.confirm_delete_rule_action")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteDiscount} onOpenChange={(o) => !o && setDeleteDiscount(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("billing.confirm_delete_discount_title")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("billing.confirm_delete_rule_desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("shared.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDeleteDiscount()}>{tr("billing.confirm_delete_discount_action")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

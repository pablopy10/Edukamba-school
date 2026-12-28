import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogStepFooter, DialogStepNav } from "@/components/ui/dialog-steps";
import { useDialogSteps } from "@/hooks/useDialogSteps";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/hooks/use-toast";
import { invokeAdminUpdateUserEmail } from "@/lib/admin/invokeAdminUpdateUserEmail";
import { invokeAdminUpdateUserPassword } from "@/lib/admin/invokeAdminUpdateUserPassword";
import { useTranslation } from "react-i18next";

export type GuardianRow = {
  profile_id: string;
  full_name: string;
  phone: string | null;
  tax_id: string | null;
  /** Email da conta Auth / perfil (login). */
  email: string | null;
  student_ids: string[];
  student_names: string[];
  classroom_ids: string[];
};

type StudentOpt = { id: string; full_name: string };

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  students: StudentOpt[];
  guardian?: GuardianRow | null;
  onSaved: () => void;
}

export const GuardianFormDialog = ({ open, onOpenChange, students, guardian, onSaved }: Props) => {
  const isEdit = !!guardian;
  const [loading, setLoading] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [taxId, setTaxId] = useState("");
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [password, setPassword] = useState("");
  const { t } = useTranslation("pages", { keyPrefix: "educadores.form" });
  const { t: tShared } = useTranslation("pages");
  const { step, goTo, goNext, goBack } = useDialogSteps(open);
  const stepCount = 2;

  useEffect(() => {
    if (open) {
      if (guardian) {
        setFullName(guardian.full_name ?? "");
        setEmail(guardian.email ?? "");
        setPhone(guardian.phone ?? "");
        setTaxId(guardian.tax_id ?? "");
        setStudentIds(guardian.student_ids ?? []);
        setPassword("");
      } else {
        setFullName(""); setEmail(""); setPhone(""); setTaxId("");
        setStudentIds([]);
        setPassword("");
      }
      setStudentSearch("");
    }
  }, [open, guardian]);

  const toggleStudent = (id: string) =>
    setStudentIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const validateStep = (current: number) => {
    if (current === 1 && !fullName.trim()) {
      toast({ title: t("toast_name_required"), variant: "destructive" });
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!validateStep(1)) return;
    setLoading(true);
    try {
      if (isEdit && guardian) {
        const nextEmail = email.trim().toLowerCase();
        const prevEmail = (guardian.email ?? "").trim().toLowerCase();
        if (nextEmail.length === 0) {
          toast({ title: t("toast_email_required_edit"), variant: "destructive" });
          setLoading(false);
          return;
        }
        if (nextEmail !== prevEmail) {
          const fx = await invokeAdminUpdateUserEmail(guardian.profile_id, nextEmail);
          if (!fx.ok) {
            toast({ title: t("toast_email_update_fail"), description: fx.message, variant: "destructive" });
            setLoading(false);
            return;
          }
        }
        if (password.length > 0) {
          if (password.length < 6) {
            toast({ title: t("toast_password_short"), variant: "destructive" });
            setLoading(false);
            return;
          }
          const px = await invokeAdminUpdateUserPassword(guardian.profile_id, password);
          if (!px.ok) {
            toast({ title: t("toast_password_update_fail"), description: px.message, variant: "destructive" });
            setLoading(false);
            return;
          }
        }
        const { error: pErr } = await supabase.from("profiles").update({
          full_name: fullName.trim(),
          phone: phone || null,
          tax_id: taxId.trim().toUpperCase() || null,
        }).eq("id", guardian.profile_id);
        if (pErr) throw pErr;

        const previous = new Set(guardian.student_ids ?? []);
        const next = new Set(studentIds);
        const toUnlink = [...previous].filter((id) => !next.has(id));
        const toLink = [...next].filter((id) => !previous.has(id));
        if (toUnlink.length > 0) {
          const { error } = await supabase.from("students").update({ parent_id: null }).in("id", toUnlink);
          if (error) throw error;
        }
        if (toLink.length > 0) {
          const { error } = await supabase.from("students").update({ parent_id: guardian.profile_id }).in("id", toLink);
          if (error) throw error;
        }
        toast({ title: t("toast_updated") });
      } else {
        if (!email.trim()) {
          toast({ title: t("toast_email_required_edit"), variant: "destructive" });
          setLoading(false); return;
        }
        if (password.length < 6) {
          toast({ title: t("toast_password_short"), variant: "destructive" });
          setLoading(false); return;
        }
        const { data, error } = await supabase.functions.invoke("invite-guardian", {
          body: {
            full_name: fullName.trim(),
            email: email.trim(),
            phone: phone || null,
            tax_id: taxId.trim().toUpperCase() || null,
            student_ids: studentIds,
            password,
          },
        });
        if (error) throw error;
        if ((data as any)?.error) throw new Error((data as any).error);
        toast({
          title: t("toast_created_title"),
          description: t("toast_created_description", { email: email.trim() }),
        });
      }
      onSaved();
      onOpenChange(false);
    } catch (e: any) {
      toast({ title: t("toast_generic_error"), description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const filteredStudents = [...students]
    .filter((s) =>
      !studentSearch.trim() || s.full_name.toLowerCase().includes(studentSearch.toLowerCase()),
    )
    .sort((a, b) =>
      a.full_name.localeCompare(b.full_name, undefined, { numeric: true, sensitivity: "base" }),
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90dvh,44rem)] max-w-lg flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("title_edit") : t("title_create")}</DialogTitle>
          <DialogDescription>
            {isEdit ? t("desc_edit") : t("desc_create")}
          </DialogDescription>
        </DialogHeader>

        <DialogStepNav
          current={step}
          onSelect={(target) => goTo(target, validateStep)}
          steps={[
            { label: t("step_1"), hint: t("step_1_hint") },
            { label: t("step_2"), hint: t("step_2_hint") },
          ]}
        />

        <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
          {step === 1 && (
            <>
              <div className="sm:col-span-2">
                <Label htmlFor="gn">{t("full_name_label")}</Label>
                <Input id="gn" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder={t("full_name_placeholder")} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="ge">{isEdit ? t("email_label_login") : t("email_label_plain")}</Label>
                <Input id="ge" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("email_placeholder")} />
                {isEdit && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("email_hint_edit")}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="gp">{t("phone_label")}</Label>
                <Input id="gp" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("phone_placeholder")} />
              </div>
              <div>
                <Label htmlFor="gnif">NIF</Label>
                <Input id="gnif" value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="001699891LA037" maxLength={14} />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="gpw">{isEdit ? t("password_new") : t("password_label")}</Label>
                <Input
                  id="gpw"
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("password_placeholder")}
                  autoComplete="new-password"
                />
                <p className="text-xs text-muted-foreground">{isEdit ? t("password_hint_edit") : t("password_hint")}</p>
              </div>
            </>
          )}
          {step === 2 && (
            <div className="sm:col-span-2">
              <Label>{t("students_label", { count: studentIds.length })}</Label>
              <Input
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder={t("student_search_placeholder")}
                className="mt-1"
              />
              <div className="mt-2 max-h-48 overflow-y-auto rounded-md border border-border">
                {filteredStudents.length === 0 ? (
                  <p className="p-3 text-center text-xs text-muted-foreground">{t("students_empty")}</p>
                ) : (
                  filteredStudents.map((s) => {
                    const checked = studentIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className="flex cursor-pointer items-center gap-3 border-b border-border px-3 py-2 last:border-0 hover:bg-muted/50"
                      >
                        <Checkbox checked={checked} onCheckedChange={() => toggleStudent(s.id)} />
                        <span className="text-sm text-foreground">{s.full_name}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <DialogStepFooter
          step={step}
          stepCount={stepCount}
          loading={loading}
          onCancel={() => onOpenChange(false)}
          onBack={goBack}
          onContinue={() => (step === stepCount ? void handleSubmit() : goNext(stepCount, validateStep))}
          cancelLabel={t("cancel")}
          backLabel={tShared("shared.back")}
          continueLabel={tShared("shared.continue")}
          submitLabel={isEdit ? t("submit_edit") : t("submit_create")}
        />
      </DialogContent>
    </Dialog>
  );
};
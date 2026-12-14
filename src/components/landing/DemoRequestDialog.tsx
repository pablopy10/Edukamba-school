import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export type LandingLeadKind = "demo" | "plans";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind?: LandingLeadKind;
};

export function DemoRequestDialog({ open, onOpenChange, kind = "demo" }: Props) {
  const keyPrefix = kind === "plans" ? "landing.plans_form" : "landing.demo_form";
  const { t } = useTranslation("pages", { keyPrefix });
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  const reset = () => {
    setFullName("");
    setEmail("");
    setPhone("");
    setSchoolName("");
    setMessage("");
    setWebsite("");
    setSubmittedEmail(null);
  };

  useEffect(() => {
    if (!open) reset();
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    const trimmedEmail = email.trim();
    try {
      const { data, error } = await supabase.functions.invoke("request-demo", {
        body: {
          kind,
          full_name: fullName.trim(),
          email: trimmedEmail,
          phone: phone.trim() || undefined,
          school_name: schoolName.trim(),
          message: message.trim() || undefined,
          website: website.trim() || undefined,
        },
      });
      if (error) throw error;
      if (data && typeof data === "object" && "error" in data && data.error) {
        throw new Error(String(data.error));
      }
      setSubmittedEmail(trimmedEmail);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast({ title: t("toast_error_title"), description: msg, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        {submittedEmail ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-pastel-green text-pastel-green-foreground">
              <CheckCircle2 className="h-7 w-7" strokeWidth={2} />
            </div>
            <DialogHeader className="space-y-2">
              <DialogTitle className="text-center">{t("success_title")}</DialogTitle>
              <DialogDescription className="text-center text-base text-muted-foreground">
                {t("success_desc", { email: submittedEmail })}
              </DialogDescription>
            </DialogHeader>
            <Button type="button" className="mt-2 rounded-full" onClick={() => onOpenChange(false)}>
              {t("close")}
            </Button>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("title")}</DialogTitle>
              <DialogDescription>{t("subtitle")}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor={`${kind}-name`}>{t("full_name")}</Label>
                <Input
                  id={`${kind}-name`}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  maxLength={120}
                  autoComplete="name"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${kind}-email`}>{t("email")}</Label>
                <Input
                  id={`${kind}-email`}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  maxLength={160}
                  autoComplete="email"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${kind}-phone`}>{t("phone")}</Label>
                <Input
                  id={`${kind}-phone`}
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={40}
                  autoComplete="tel"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${kind}-school`}>{t("school_name")}</Label>
                <Input
                  id={`${kind}-school`}
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  required
                  maxLength={160}
                  autoComplete="organization"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${kind}-message`}>{t("message")}</Label>
                <Textarea
                  id={`${kind}-message`}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={2000}
                  rows={4}
                  placeholder={t("message_placeholder")}
                  className="rounded-xl resize-none"
                />
              </div>
              <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0" aria-hidden>
                <Label htmlFor={`${kind}-website`}>Website</Label>
                <Input
                  id={`${kind}-website`}
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button type="button" variant="outline" className="rounded-full" onClick={() => onOpenChange(false)}>
                  {t("cancel")}
                </Button>
                <Button type="submit" disabled={submitting} className="rounded-full gap-2">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {t("submit")}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

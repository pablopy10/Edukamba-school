import { Link, useNavigate } from "react-router-dom";
import { Building2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useTranslation } from "react-i18next";

interface FilialEncerradaProps {
  schoolName?: string | null;
}

const FilialEncerrada = ({ schoolName }: FilialEncerradaProps) => {
  const navigate = useNavigate();
  const { t } = useTranslation("pages");

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    navigate("/auth", { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-lg rounded-2xl border-border/60 p-8 shadow-card">
        <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <Building2 className="h-7 w-7" />
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("filial_closed.heading")}
        </h1>

        <p className="mt-3 text-sm text-muted-foreground">
          {schoolName
            ? t("filial_closed.intro_with_school", { school: schoolName })
            : t("filial_closed.intro_no_school")}
        </p>

        <div className="mt-6 rounded-xl border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground">
          {t("filial_closed.blocked_hint")}
        </div>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button asChild className="flex-1 rounded-full" size="lg">
            <a href="mailto:suporte@edukamba.ao?subject=Filial%20escolar%20removida">
              {t("filial_closed.contact_support")}
            </a>
          </Button>
          <Button
            variant="outline"
            className="flex-1 rounded-full"
            size="lg"
            onClick={() => void handleSignOut()}
          >
            <LogOut className="mr-2 h-4 w-4" />
            {t("filial_closed.sign_out")}
          </Button>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          <Link to="/" className="hover:text-foreground">
            {t("filial_closed.back_home")}
          </Link>
        </p>
      </Card>
    </div>
  );
};

export default FilialEncerrada;

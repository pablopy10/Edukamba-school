import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { StudentCreditsPanel } from "@/components/finance/StudentCreditsPanel";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";

export default function FinanceiroCredito() {
  const [schoolId, setSchoolId] = useState<string | null>(null);

  const resolve = useCallback(async () => {
    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id, support_context_school_id")
      .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
      .single();
    setSchoolId(effectiveSchoolIdFromProfile(profile));
  }, []);

  useEffect(() => {
    void resolve();
  }, [resolve]);

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <div className="flex flex-col gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Crédito</h1>
          <p className="text-sm text-muted-foreground">
            Alunos com saldo disponível para abater em faturas e histórico de movimentos.
          </p>
        </div>
        <FinanceiroSubnav />
      </div>

      <StudentCreditsPanel schoolId={schoolId} />
    </div>
  );
}

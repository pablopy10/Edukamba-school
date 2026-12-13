import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { FinanceiroSubnav } from "@/components/finance/FinanceiroSubnav";
import { CashSessionPanel } from "@/components/finance/CashSessionPanel";
import { DebtAgreementsPanel } from "@/components/finance/DebtAgreementsPanel";
import { IvaMapCard } from "@/components/finance/IvaMapCard";
import { CollectionOutboxPanel } from "@/components/finance/CollectionOutboxPanel";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function FinanceiroTesouraria() {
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
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tesouraria</h1>
          <p className="text-sm text-muted-foreground">
            Fecho de caixa, mapa IVA, régua de cobrança e acordos parcelados.
          </p>
        </div>
        <FinanceiroSubnav />
      </div>

      <Tabs defaultValue="caixa">
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="caixa">Fecho de caixa</TabsTrigger>
          <TabsTrigger value="iva">Mapa IVA</TabsTrigger>
          <TabsTrigger value="regua">Régua / WhatsApp</TabsTrigger>
          <TabsTrigger value="acordos">Acordos</TabsTrigger>
        </TabsList>
        <TabsContent value="caixa" className="mt-4">
          <CashSessionPanel schoolId={schoolId} />
        </TabsContent>
        <TabsContent value="iva" className="mt-4">
          <IvaMapCard schoolId={schoolId} />
        </TabsContent>
        <TabsContent value="regua" className="mt-4">
          <CollectionOutboxPanel schoolId={schoolId} />
        </TabsContent>
        <TabsContent value="acordos" className="mt-4">
          <DebtAgreementsPanel schoolId={schoolId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

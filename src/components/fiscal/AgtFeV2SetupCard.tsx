import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";
import {
  requestAgtSeriesForYear,
  uploadSchoolAgtKey,
} from "@/lib/fiscal/agtFeV2/invokeAgtElectronicBilling";

type Props = { schoolId: string };

/**
 * Painel FE v2.0 — carregar chave do contribuinte + solicitar séries AGT.
 */
export function AgtFeV2SetupCard({ schoolId }: Props) {
  const [privatePem, setPrivatePem] = useState("");
  const [publicPem, setPublicPem] = useState("");
  const [establishment, setEstablishment] = useState("SEDE");
  const [eac, setEac] = useState("");
  const [environment, setEnvironment] = useState<"homologation" | "production">("homologation");
  const [busy, setBusy] = useState(false);

  const saveKey = async () => {
    setBusy(true);
    try {
      await uploadSchoolAgtKey({
        schoolId,
        privateKeyPem: privatePem,
        publicKeyPem: publicPem || undefined,
        establishmentNumber: establishment || "SEDE",
        eacCode: eac || undefined,
        environment,
      });
      toast({
        title: "Chave AGT guardada",
        description: "Chave do contribuinte encriptada. Pode solicitar séries oficiais.",
      });
      setPrivatePem("");
    } catch (e) {
      toast({
        title: "Erro ao guardar chave",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const requestSeries = async () => {
    setBusy(true);
    try {
      const year = new Date().getFullYear();
      // Após 15 Dez: também pedir ano seguinte
      const years = [year];
      const today = new Date();
      if (today.getMonth() === 11 && today.getDate() > 15) years.push(year + 1);

      for (const y of years) {
        await requestAgtSeriesForYear(schoolId, y);
      }
      toast({
        title: "Séries solicitadas",
        description: `Pedido AGT enviado para ${years.join(" e ")} (FT/FR/RC/NC/ND).`,
      });
    } catch (e) {
      toast({
        title: "Erro ao solicitar séries",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Faturação Electrónica AGT v2.0</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Carregue a chave privada RSA (≥2048) emitida no Portal do Contribuinte. A chave do
          software Edukamba fica nos Secrets Supabase (<code>AGT_SOFTWARE_PRIVATE_KEY</code>).
        </p>

        <div className="grid gap-2">
          <Label htmlFor="agt-priv">Chave privada PEM (escola)</Label>
          <Textarea
            id="agt-priv"
            rows={5}
            placeholder="-----BEGIN RSA PRIVATE KEY-----"
            value={privatePem}
            onChange={(e) => setPrivatePem(e.target.value)}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="agt-pub">Chave pública PEM (opcional)</Label>
          <Textarea
            id="agt-pub"
            rows={3}
            placeholder="-----BEGIN PUBLIC KEY-----"
            value={publicPem}
            onChange={(e) => setPublicPem(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="grid gap-2">
            <Label>Estabelecimento</Label>
            <Input value={establishment} onChange={(e) => setEstablishment(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>Código CAE / EAC</Label>
            <Input value={eac} onChange={(e) => setEac(e.target.value)} placeholder="opcional" />
          </div>
          <div className="grid gap-2">
            <Label>Ambiente</Label>
            <Select
              value={environment}
              onValueChange={(v) => setEnvironment(v as "homologation" | "production")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="homologation">Homologação</SelectItem>
                <SelectItem value="production">Produção</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy || !privatePem.trim()} onClick={() => void saveKey()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Guardar chave
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void requestSeries()}>
            Solicitar séries AGT
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

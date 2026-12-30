import { createContext, useContext, useEffect, useMemo, useRef, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { TENANT_CHANGED_EVENT } from "@/lib/tenantBroadcast";
import { isProductModuleDisabled } from "@/lib/productDisabledModules";
import { fetchSessionProfile } from "@/lib/sessionProfile";
import { effectiveSchoolIdFromProfile } from "@/lib/effectiveTenant";

export { isProductModuleDisabled, PRODUCT_DISABLED_MODULE_KEYS as PRODUCT_DISABLED_MODULES } from "@/lib/productDisabledModules";

export type ModuleKey =
  | "professores"
  | "alunos"
  | "matriculas"
  | "cursos"
  | "turmas"
  | "disciplinas"
  | "educadores"
  | "presencas"
  | "horario"
  | "avaliacoes"
  | "notas"
  | "eventos"
  | "extracurriculares"
  | "pedidos"
  | "material"
  | "propinas"
  | "cobrancas"
  | "documentos_fiscais"
  | "financas"
  | "orcamentos"
  | "relatorios"
  | "timesheet"
  | "transportes"
  | "refeicoes"
  | "documentos"
  | "website"
  | "leads";

export const moduleMeta: Record<ModuleKey, { label: string; description: string; path: string }> = {
  professores: { label: "Professores", description: "Gestão dos professores e docentes da escola.", path: "/professores" },
  alunos: { label: "Alunos", description: "Lista, fichas e perfis dos alunos.", path: "/alunos" },
  matriculas: { label: "Matrículas", description: "Inscrições e renovações dos alunos.", path: "/matriculas" },
  cursos: { label: "Cursos", description: "Catálogo de cursos oferecidos.", path: "/cursos" },
  turmas: { label: "Turmas", description: "Organização das turmas por ano e curso.", path: "/turmas" },
  disciplinas: { label: "Disciplinas", description: "Disciplinas lecionadas em cada curso.", path: "/disciplinas" },
  educadores: { label: "Encarregados", description: "Encarregados de educação ligados aos alunos.", path: "/educadores" },
  presencas: { label: "Presenças", description: "Registo diário de presenças dos alunos.", path: "/presencas" },
  horario: { label: "Horário", description: "Horário das turmas e dos professores.", path: "/horario" },
  avaliacoes: { label: "Avaliações", description: "Testes, exames e trabalhos avaliados.", path: "/avaliacoes" },
  notas: { label: "Notas", description: "Consulta de notas por turma e disciplina.", path: "/notas" },
  eventos: { label: "Eventos", description: "Eventos escolares e calendário institucional.", path: "/eventos" },
  extracurriculares: { label: "Extracurriculares", description: "Atividades fora do plano curricular.", path: "/extracurriculares" },
  pedidos: { label: "Pedidos", description: "Pedidos de ausência e aprovações.", path: "/pedidos" },
  material: { label: "Material", description: "Stock e pedidos de material escolar.", path: "/material" },
  propinas: { label: "Propinas", description: "Regras de cobrança, lista de propinas, validação e lembretes.", path: "/propinas" },
  cobrancas: { label: "Cobranças", description: "Hub de cobranças por origem (propinas, matrículas, transportes, refeições e mais).", path: "/financeiro/cobrancas" },
  documentos_fiscais: { label: "Documentos fiscais", description: "Faturas (compositor manual), recibos e documentos fiscais AGT.", path: "/financeiro/documentos" },
  financas: { label: "Finanças", description: "Despesas, receitas e visão financeira geral.", path: "/financas" },
  orcamentos: { label: "Orçamentos", description: "Criação e gestão de orçamentos e propostas comerciais.", path: "/orcamentos" },
  relatorios: { label: "Relatórios", description: "Exportações e análises da escola.", path: "/relatorios" },
  timesheet: { label: "Timesheet", description: "Controlo de horas dos funcionários.", path: "/timesheet" },
  transportes: { label: "Transporte", description: "Giros escolares, paragens, inscrições e mensalidade do transporte.", path: "/transportes" },
  refeicoes: { label: "Refeições", description: "Planos do refeitório, regras de cobrança, inscrições e pagamentos.", path: "/refeicoes" },
  documentos: { label: "Documentos", description: "Documentos escolares, pedidos de assinatura e formulários.", path: "/documentos" },
  website: { label: "Website", description: "Site institucional público da escola e captura de leads.", path: "/website" },
  leads: { label: "Leads", description: "Funil de admissões e leads do website.", path: "/leads" },
};

export type PlanType = "Essencial" | "Pro" | "Enterprise";

/** Agrupamento de UI na página Módulos (espelha clusters do menu). */
export type ModuleDomain = "academico" | "operacoes" | "financeiro" | "servicos" | "marketing";

export const moduleDomain: Record<ModuleKey, ModuleDomain> = {
  professores: "academico",
  alunos: "academico",
  matriculas: "academico",
  cursos: "academico",
  turmas: "academico",
  disciplinas: "academico",
  educadores: "academico",
  presencas: "academico",
  horario: "academico",
  avaliacoes: "academico",
  notas: "academico",
  eventos: "operacoes",
  extracurriculares: "operacoes",
  pedidos: "operacoes",
  timesheet: "operacoes",
  documentos: "operacoes",
  propinas: "financeiro",
  cobrancas: "financeiro",
  documentos_fiscais: "financeiro",
  financas: "financeiro",
  orcamentos: "financeiro",
  relatorios: "financeiro",
  transportes: "servicos",
  refeicoes: "servicos",
  material: "servicos",
  website: "marketing",
  leads: "marketing",
};

export const moduleDomainOrder: ModuleDomain[] = ["academico", "operacoes", "financeiro", "servicos", "marketing"];

export const modulePlan: Record<ModuleKey, PlanType> = {
  professores: "Essencial",
  alunos: "Essencial",
  matriculas: "Essencial",
  cursos: "Essencial",
  turmas: "Essencial",
  disciplinas: "Essencial",
  educadores: "Essencial",
  presencas: "Essencial",
  horario: "Essencial",
  avaliacoes: "Essencial",
  notas: "Essencial",
  eventos: "Essencial",
  propinas: "Essencial",
  cobrancas: "Essencial",
  documentos_fiscais: "Essencial",
  financas: "Essencial",
  orcamentos: "Pro",
  relatorios: "Essencial",
  extracurriculares: "Pro",
  pedidos: "Pro",
  timesheet: "Pro",
  material: "Enterprise",
  transportes: "Enterprise",
  refeicoes: "Enterprise",
  documentos: "Essencial",
  website: "Pro",
  leads: "Pro",
};

const planRank: Record<PlanType, number> = { Essencial: 1, Pro: 2, Enterprise: 3 };

export const isModuleAllowedForPlan = (key: ModuleKey, plan: PlanType): boolean =>
  planRank[plan] >= planRank[modulePlan[key]];

const STORAGE_KEY = "edukamba.modules";
const SETTINGS_VISIBILITY_KEY = "module_visibility";

const moduleKeysAll = Object.keys(moduleMeta) as ModuleKey[];

const defaults: Record<ModuleKey, boolean> = moduleKeysAll.reduce(
  (acc, k) => ({ ...acc, [k]: !isProductModuleDisabled(k) }),
  {} as Record<ModuleKey, boolean>,
);

function coerceModuleKey(raw: string): ModuleKey | null {
  return moduleKeysAll.includes(raw as ModuleKey) ? (raw as ModuleKey) : null;
}

function buildEffectivePrefs(
  prefs: Record<ModuleKey, boolean>,
  plan: PlanType,
): Record<ModuleKey, boolean> {
  const next = { ...prefs };
  moduleKeysAll.forEach((k) => {
    if (isProductModuleDisabled(k) || !isModuleAllowedForPlan(k, plan)) next[k] = false;
  });
  return next;
}

function readLegacyLocalPrefs(): Record<ModuleKey, boolean> {
  if (typeof window === "undefined") return { ...defaults };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...defaults };
    const parsed = JSON.parse(raw) as Partial<Record<ModuleKey, boolean>> & { pagamentos?: boolean };
    const { pagamentos: _removedPagamentos, ...rest } = parsed;
    return { ...defaults, ...rest };
  } catch {
    return { ...defaults };
  }
}

function parseVisibility(raw: unknown): Partial<Record<ModuleKey, boolean>> | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Partial<Record<ModuleKey, boolean>> = {};
  let any = false;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const mk = coerceModuleKey(k);
    if (mk && typeof v === "boolean") {
      out[mk] = v;
      any = true;
    }
  }
  return any ? out : null;
}

/** Preferências guardadas pelo utilizador × plano SaaS × bloqueios da plataforma (Edukamba). */
type Ctx = {
  modules: Record<ModuleKey, boolean>;
  prefsReady: boolean;
  setModule: (key: ModuleKey, enabled: boolean) => void;
  setAll: (enabled: boolean) => void;
  resetDefaults: () => void;
  plan: PlanType;
  isAllowed: (key: ModuleKey) => boolean;
  isPlatformForcedOff: (key: ModuleKey) => boolean;
};

const ModulesContext = createContext<Ctx | undefined>(undefined);

export const ModulesProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [plan, setPlan] = useState<PlanType>("Enterprise");
  const [tenantEpoch, setTenantEpoch] = useState(0);
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [prefsReady, setPrefsReady] = useState(false);
  const [platformForcedOff, setPlatformForcedOff] = useState<Partial<Record<ModuleKey, boolean>>>({});
  const [prefs, setPrefs] = useState<Record<ModuleKey, boolean>>(() => readLegacyLocalPrefs());
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onTenant = () => setTenantEpoch((e) => e + 1);
    window.addEventListener(TENANT_CHANGED_EVENT, onTenant);
    return () => window.removeEventListener(TENANT_CHANGED_EVENT, onTenant);
  }, []);

  // Plano SaaS + bloqueios + visibilidade por escola (schools.settings.module_visibility).
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setPrefsReady(false);
    (async () => {
      let profile;
      try {
        profile = await fetchSessionProfile(user.id);
      } catch {
        return;
      }
      if (cancelled || !profile) return;
      const sid = effectiveSchoolIdFromProfile(profile);
      if (!sid) {
        setSchoolId(null);
        setPlatformForcedOff({});
        setPrefsReady(true);
        return;
      }

      const { data: billingSid, error: billingErr } = await supabase.rpc("get_my_billing_school_id");
      const subSchoolId = !billingErr && typeof billingSid === "string" && billingSid.length > 0 ? billingSid : sid;
      const [{ data: sub }, { data: locks }, { data: school }] = await Promise.all([
        supabase.from("saas_subscriptions").select("plan_type").eq("school_id", subSchoolId).maybeSingle(),
        supabase.from("saas_platform_module_locks").select("module_key").eq("school_id", sid),
        supabase.from("schools").select("settings").eq("id", sid).maybeSingle(),
      ]);
      if (cancelled) return;

      const p = (sub?.plan_type as PlanType) ?? "Enterprise";
      const nextPlan = p === "Essencial" || p === "Pro" || p === "Enterprise" ? p : "Enterprise";
      setPlan(nextPlan);

      const off: Partial<Record<ModuleKey, boolean>> = {};
      (locks ?? []).forEach((row) => {
        const mk = coerceModuleKey(row.module_key);
        if (mk) off[mk] = true;
      });
      setPlatformForcedOff(off);

      const settings = (school?.settings ?? {}) as Record<string, unknown>;
      const fromDb = parseVisibility(settings[SETTINGS_VISIBILITY_KEY]);
      const legacy = readLegacyLocalPrefs();
      const merged = buildEffectivePrefs({ ...defaults, ...(fromDb ?? legacy) }, nextPlan);
      setPrefs(merged);
      setSchoolId(sid);

      if (!fromDb) {
        const nextSettings = { ...settings, [SETTINGS_VISIBILITY_KEY]: merged };
        await supabase.from("schools").update({ settings: nextSettings }).eq("id", sid);
      }

      if (cancelled) return;
      setPrefsReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, tenantEpoch]);

  useEffect(() => {
    setPrefs((prev) => buildEffectivePrefs(prev, plan));
  }, [plan]);

  // Cache local + persistência na escola (debounce).
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
    if (!prefsReady || !schoolId) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void (async () => {
        const { data: current } = await supabase.from("schools").select("settings").eq("id", schoolId).maybeSingle();
        const settings = (current?.settings ?? {}) as Record<string, unknown>;
        const nextSettings = { ...settings, [SETTINGS_VISIBILITY_KEY]: prefs };
        const { error } = await supabase.from("schools").update({ settings: nextSettings }).eq("id", schoolId);
        if (error) console.warn("[modules] failed to persist school visibility", error.message);
      })();
    }, 400);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [prefs, schoolId, prefsReady]);

  const modules = useMemo(() => {
    const out = { ...defaults };
    moduleKeysAll.forEach((k) => {
      out[k] =
        !isProductModuleDisabled(k) &&
        prefs[k] &&
        isModuleAllowedForPlan(k, plan) &&
        !platformForcedOff[k];
    });
    return out;
  }, [prefs, platformForcedOff, plan]);

  const value = useMemo<Ctx>(
    () => ({
      modules,
      prefsReady,
      setModule: (key, enabled) => {
        if (isProductModuleDisabled(key) || platformForcedOff[key]) {
          toast.error("Este módulo foi desactivado pela Edukamba. Contacte-nos para o reactivar.");
          return;
        }
        if (enabled && !isModuleAllowedForPlan(key, plan)) return;
        setPrefs((prev) => ({ ...prev, [key]: enabled }));
      },
      setAll: (enabled) =>
        setPrefs(() =>
          moduleKeysAll.reduce(
            (acc, k) => {
              let next = enabled && isModuleAllowedForPlan(k, plan) && !isProductModuleDisabled(k);
              if (platformForcedOff[k]) next = false;
              acc[k] = next;
              return acc;
            },
            { ...defaults },
          ),
        ),
      resetDefaults: () =>
        setPrefs(
          moduleKeysAll.reduce(
            (acc, k) => ({
              ...acc,
              [k]:
                !isProductModuleDisabled(k) &&
                isModuleAllowedForPlan(k, plan) &&
                !platformForcedOff[k],
            }),
            {} as Record<ModuleKey, boolean>,
          ),
        ),
      plan,
      isAllowed: (key) => !isProductModuleDisabled(key) && isModuleAllowedForPlan(key, plan),
      isPlatformForcedOff: (key) => isProductModuleDisabled(key) || platformForcedOff[key] === true,
    }),
    [modules, platformForcedOff, plan, prefsReady],
  );

  return <ModulesContext.Provider value={value}>{children}</ModulesContext.Provider>;
};

export const useModules = () => {
  const ctx = useContext(ModulesContext);
  if (!ctx) {
    return {
      modules: defaults,
      prefsReady: true,
      setModule: () => {},
      setAll: () => {},
      resetDefaults: () => {},
      plan: "Enterprise" as PlanType,
      isAllowed: () => true,
      isPlatformForcedOff: () => false,
    } as Ctx;
  }
  return ctx;
};

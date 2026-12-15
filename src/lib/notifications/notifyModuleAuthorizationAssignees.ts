import { supabase } from "@/integrations/supabase/client";
import { fetchClassroomRosterByEnrollments } from "@/lib/classroomRoster";
import { moduleMeta, type ModuleKey } from "@/context/ModulesContext";

export type AuthorizationNotifyModule = "extracurricular" | "transport" | "meal" | "event" | "enrollment";

const MODULE_ROUTE_KEY: Record<AuthorizationNotifyModule, ModuleKey> = {
  extracurricular: "extracurriculares",
  transport: "transportes",
  meal: "refeicoes",
  event: "eventos",
  enrollment: "matriculas",
};

const MODULE_LABEL_PT: Record<AuthorizationNotifyModule, string> = {
  extracurricular: "Extracurriculares",
  transport: "Transporte escolar",
  meal: "Refeições",
  event: "Eventos",
  enrollment: "Matrículas",
};

function normalizeClassIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}

function uniqueProfileIds(ids: Array<string | null | undefined>): string[] {
  return [
    ...new Set(
      ids
        .map((x) => (typeof x === "string" ? x.trim() : ""))
        .filter((x) => x.length > 0),
    ),
  ];
}

/**
 * Resolve perfis PARENT a notificar:
 * - alunos específicos → assignee_profile_id (encarregado)
 * - turmas → encarregados dos alunos matriculados nessas turmas no ano letivo
 */
async function resolveParentRecipientIds(args: {
  templateId: string;
  schoolId: string;
  academicYearId: string | null;
  recipientMode: string;
  recipientClassroomIds: string[];
}): Promise<{ ids: string[]; detail?: string }> {
  const { templateId, schoolId, academicYearId, recipientMode, recipientClassroomIds } = args;

  if (recipientMode === "named_student_assignee") {
    const { data, error } = await supabase
      .from("module_authorization_named_recipients")
      .select("assignee_profile_id, student_id")
      .eq("template_id", templateId);
    if (error?.message?.includes("does not exist")) {
      return { ids: [], detail: "Tabela de destinatários nominal indisponível." };
    }
    if (error) throw error;
    const ids = uniqueProfileIds(
      (data ?? []).map((r: { assignee_profile_id?: string | null }) => r.assignee_profile_id),
    );
    if (ids.length === 0) {
      return { ids: [], detail: "Nenhum encarregado associado aos alunos seleccionados." };
    }
    return { ids };
  }

  if (recipientClassroomIds.length === 0) {
    return { ids: [], detail: "Nenhuma turma seleccionada." };
  }
  if (!academicYearId) {
    return { ids: [], detail: "Seleccione o ano letivo no cabeçalho para notificar as turmas." };
  }

  const roster = await fetchClassroomRosterByEnrollments({
    academicYearId,
    classroomIds: recipientClassroomIds,
    schoolId,
    studentSelect: "id, full_name, enrollment_number, avatar_color, school_id, parent_id",
  });

  const ids = uniqueProfileIds(roster.map((s) => (s as { parent_id?: string | null }).parent_id));
  if (roster.length === 0) {
    return { ids: [], detail: "Não há alunos matriculados nas turmas seleccionadas neste ano." };
  }
  if (ids.length === 0) {
    return {
      ids: [],
      detail: `Há ${roster.length} aluno(s) nas turmas, mas nenhum tem encarregado associado.`,
    };
  }
  return { ids };
}

const INSERT_CHUNK = 45;

/**
 * Insere uma linha em `notifications` por encarregado.
 * O webhook da BD dispara push (OneSignal) e email (Brevo) via edge functions.
 */
export async function notifyModuleAuthorizationAssignees(args: {
  schoolId: string;
  actorId: string;
  module: AuthorizationNotifyModule;
  academicYearId?: string | null;
  template: {
    id: string;
    title: string;
    is_active: boolean;
    recipient_mode?: string | null;
    recipient_classroom_ids?: unknown;
  };
}): Promise<{ sent: number; error?: string; detail?: string }> {
  const { schoolId, actorId, module, template, academicYearId = null } = args;
  if (!template.is_active || !schoolId.trim() || !actorId.trim()) {
    return { sent: 0, detail: "Autorização inactiva ou sessão inválida." };
  }

  const rawMode =
    typeof template.recipient_mode === "string" && template.recipient_mode.trim()
      ? template.recipient_mode.trim()
      : "";
  const recipientMode =
    rawMode === "named_student_assignee" ? "named_student_assignee" : "classroom_homeroom_teachers";

  let recipientIds: string[] = [];
  let resolveDetail: string | undefined;
  try {
    const resolved = await resolveParentRecipientIds({
      templateId: template.id,
      schoolId,
      academicYearId,
      recipientMode,
      recipientClassroomIds: normalizeClassIds(template.recipient_classroom_ids),
    });
    recipientIds = resolved.ids;
    resolveDetail = resolved.detail;
  } catch (e) {
    return { sent: 0, error: e instanceof Error ? e.message : String(e) };
  }

  if (recipientIds.length === 0) {
    return { sent: 0, detail: resolveDetail ?? "Nenhum encarregado para notificar." };
  }

  const { data: actor } = await supabase.from("profiles").select("full_name").eq("id", actorId).maybeSingle();
  const actorName = typeof actor?.full_name === "string" ? actor.full_name.trim() || null : null;

  const path = `${moduleMeta[MODULE_ROUTE_KEY[module]].path}?tab=autorizacoes`;
  const area = MODULE_LABEL_PT[module];
  const formTitle = template.title.trim() || "Autorização";

  const title = `Nova autorização: ${formTitle}`;
  const description = [
    `A escola publicou a autorização «${formTitle}» (${area}) para preenchimento pelo encarregado de educação.`,
    "",
    "Abra a área Autorizações neste módulo para preencher e submeter.",
  ].join("\n");

  const rows = recipientIds.map((recipient_id) => ({
    school_id: schoolId,
    recipient_id,
    actor_id: actorId,
    actor_name: actorName,
    category: "MODULE_AUTHORIZATION",
    title,
    description,
    link: path,
    status: "unread" as const,
  }));

  let sent = 0;
  try {
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      const slice = rows.slice(i, i + INSERT_CHUNK);
      const { error } = await supabase.from("notifications").insert(slice as never[]);
      if (error) {
        return { sent, error: error.message };
      }
      sent += slice.length;
    }
  } catch (e) {
    return {
      sent,
      error: e instanceof Error ? e.message : String(e),
    };
  }

  return { sent };
}

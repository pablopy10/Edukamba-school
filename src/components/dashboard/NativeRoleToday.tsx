import { useTranslation } from "react-i18next";
import type { UserRole } from "@/hooks/useUserRole";
import { StudentTodayScheduleCard } from "@/components/dashboard/StudentTodayScheduleCard";
import { HonorRollCard } from "@/components/dashboard/HonorRollCard";
import { ComplaintsCard } from "@/components/dashboard/ComplaintsCard";

/** Home da app instalada (não-gestor): cartões do dia, sem atalhos rápidos. */
export function NativeRoleToday({
  role,
  studentScopeId,
}: {
  role: UserRole;
  studentScopeId?: string | null;
}) {
  const { t } = useTranslation("common");

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("dashboard.today.title")}</h1>

      {role === "STUDENT" && (
        <section className="grid grid-cols-1 gap-4">
          <StudentTodayScheduleCard />
          <HonorRollCard />
          <ComplaintsCard studentScopeId={studentScopeId ?? undefined} />
        </section>
      )}

      {role === "PARENT" && (
        <section className="grid grid-cols-1 gap-4">
          <HonorRollCard />
          <ComplaintsCard />
        </section>
      )}

      {role === "TEACHER" && (
        <section className="grid grid-cols-1 gap-4">
          <HonorRollCard />
          <ComplaintsCard />
        </section>
      )}

      {role !== "STUDENT" && role !== "PARENT" && role !== "TEACHER" && (
        <section className="grid grid-cols-1 gap-4">
          <ComplaintsCard />
        </section>
      )}
    </div>
  );
}

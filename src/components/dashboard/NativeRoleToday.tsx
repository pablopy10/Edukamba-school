import { Link } from "react-router-dom";
import {
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  MessageCircle,
  NotebookPen,
  Users,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { UserRole } from "@/hooks/useUserRole";
import { StudentTodayScheduleCard } from "@/components/dashboard/StudentTodayScheduleCard";
import { HonorRollCard } from "@/components/dashboard/HonorRollCard";
import { ComplaintsCard } from "@/components/dashboard/ComplaintsCard";
import { cn } from "@/lib/utils";

type Action = {
  to: string;
  icon: typeof ClipboardCheck;
  label: string;
  tone: string;
};

/** Home nativa compacta (não-gestor): atalhos + 1–2 cartões, sem grelha StatCard. */
export function NativeRoleToday({
  role,
  studentScopeId,
}: {
  role: UserRole;
  studentScopeId?: string | null;
}) {
  const { t } = useTranslation("common");

  const actions: Action[] =
    role === "TEACHER"
      ? [
          {
            to: "/presencas",
            icon: ClipboardCheck,
            label: t("nav.attendance"),
            tone: "bg-pastel-blue text-pastel-blue-foreground",
          },
          {
            to: "/avaliacoes",
            icon: NotebookPen,
            label: t("nav.assessments"),
            tone: "bg-pastel-yellow text-pastel-yellow-foreground",
          },
          {
            to: "/horario",
            icon: CalendarDays,
            label: t("nav.timetable"),
            tone: "bg-pastel-green text-pastel-green-foreground",
          },
          {
            to: "/chat",
            icon: MessageCircle,
            label: t("nav.chat"),
            tone: "bg-pastel-lilac text-pastel-lilac-foreground",
          },
        ]
      : role === "PARENT"
        ? [
            {
              to: "/propinas",
              icon: Wallet,
              label: t("nav.tuition"),
              tone: "bg-pastel-green text-pastel-green-foreground",
            },
            {
              to: "/notas",
              icon: BookOpen,
              label: t("nav.grades"),
              tone: "bg-pastel-yellow text-pastel-yellow-foreground",
            },
            {
              to: "/eventos",
              icon: CalendarDays,
              label: t("nav.events"),
              tone: "bg-pastel-blue text-pastel-blue-foreground",
            },
            {
              to: "/chat",
              icon: MessageCircle,
              label: t("nav.chat"),
              tone: "bg-pastel-lilac text-pastel-lilac-foreground",
            },
          ]
        : role === "STUDENT"
          ? [
              {
                to: "/presencas",
                icon: ClipboardCheck,
                label: t("nav.attendance"),
                tone: "bg-pastel-blue text-pastel-blue-foreground",
              },
              {
                to: "/horario",
                icon: CalendarDays,
                label: t("nav.timetable"),
                tone: "bg-pastel-green text-pastel-green-foreground",
              },
              {
                to: "/notas",
                icon: BookOpen,
                label: t("nav.grades"),
                tone: "bg-pastel-yellow text-pastel-yellow-foreground",
              },
              {
                to: "/eventos",
                icon: CalendarDays,
                label: t("nav.events"),
                tone: "bg-pastel-lilac text-pastel-lilac-foreground",
              },
            ]
          : [
              {
                to: "/alunos",
                icon: Users,
                label: t("nav.students"),
                tone: "bg-pastel-blue text-pastel-blue-foreground",
              },
              {
                to: "/presencas",
                icon: ClipboardCheck,
                label: t("nav.attendance"),
                tone: "bg-pastel-green text-pastel-green-foreground",
              },
              {
                to: "/chat",
                icon: MessageCircle,
                label: t("nav.chat"),
                tone: "bg-pastel-lilac text-pastel-lilac-foreground",
              },
            ];

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("dashboard.today.title")}</h1>

      <div className="flex flex-col gap-3">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.to}
              to={action.to}
              className="flex items-center gap-3 rounded-2xl bg-card p-4 shadow-card"
            >
              <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", action.tone)}>
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">{action.label}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          );
        })}
      </div>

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
    </div>
  );
}

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeAssessmentsView } from "@/components/avaliacoes/NativeAssessmentsView";
import type { TeacherAssessmentRow } from "@/lib/offline/teacherAvaliacoesQueries";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const row = (partial: Partial<TeacherAssessmentRow> & Pick<TeacherAssessmentRow, "id" | "title" | "date">): TeacherAssessmentRow => ({
  type: "teste",
  start_time: "08:00:00",
  end_time: "09:30:00",
  room: "Sala 12",
  weight: 30,
  description: null,
  classroom_id: "c1",
  subject_id: "s1",
  teacher_id: "t1",
  term_id: "term-1",
  created_by: "u1",
  ...partial,
});

const monday = new Date(2026, 11, 28); // Monday 28 Dec 2026

const baseProps = {
  locale: "pt-PT",
  loading: false,
  selectedDay: monday,
  onSelectDay: vi.fn(),
  search: "",
  onSearch: vi.fn(),
  typeFilter: "all" as const,
  onTypeFilter: vi.fn(),
  subjectFilter: "all",
  onSubjectFilter: vi.fn(),
  teacherFilter: "all",
  onTeacherFilter: vi.fn(),
  classroomFilter: "all",
  onClassroomFilter: vi.fn(),
  termFilter: "all",
  onTermFilter: vi.fn(),
  subjects: [{ id: "s1", name: "Matemática" }],
  teachers: [{ id: "t1", name: "Ana" }],
  classrooms: [{ id: "c1", name: "10A" }],
  terms: [{ id: "term-1", name: "1.º trimestre" }],
  holidays: [],
  classroomMap: new Map([["c1", "10A"]]),
  subjectMap: new Map([["s1", "Matemática"]]),
  teacherMap: new Map([["t1", "Ana"]]),
  conflictIds: new Set<string>(),
  holidayConflicts: new Map<string, string>(),
  classroomLocked: false,
  subjectLocked: false,
  teacherLocked: false,
  onOpen: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  canMutate: () => true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Avaliações no PWA móvel", () => {
  it("mostra só as avaliações do dia escolhido e abre as notas ao tocar", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    const onOpen = vi.fn();
    render(
      <NativeAssessmentsView
        {...baseProps}
        onOpen={onOpen}
        filtered={[
          row({ id: "a1", title: "Funções", date: "2026-12-28" }),
          row({ id: "a2", title: "História", date: "2026-12-30" }),
        ]}
      />,
    );

    expect(screen.getByText("Funções")).toBeTruthy();
    expect(screen.queryByText("História")).toBeNull();
    expect(screen.getByText("tap_for_grades")).toBeTruthy();

    fireEvent.click(screen.getByText("Funções"));
    expect(onOpen).toHaveBeenCalledWith("a1");
  });

  it("na pesquisa mostra os resultados de vários dias", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    render(
      <NativeAssessmentsView
        {...baseProps}
        search="teste"
        filtered={[
          row({ id: "a1", title: "Funções", date: "2026-12-28" }),
          row({ id: "a2", title: "História", date: "2026-12-30" }),
        ]}
      />,
    );

    expect(screen.getByText("search_results_heading")).toBeTruthy();
    expect(screen.getByText("Funções")).toBeTruthy();
    expect(screen.getByText("História")).toBeTruthy();
  });

  it("abre os filtros só depois de tocar em Filtros", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    render(<NativeAssessmentsView {...baseProps} filtered={[]} />);

    expect(screen.queryByText("filter_subject_placeholder")).toBeNull();
    fireEvent.click(screen.getByText("filters_btn"));
    expect(screen.getByText("all_subjects")).toBeTruthy();
  });

  it("num dia vazio oferece saltar para a próxima avaliação", () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    const onSelectDay = vi.fn();
    render(
      <NativeAssessmentsView
        {...baseProps}
        onSelectDay={onSelectDay}
        filtered={[row({ id: "a2", title: "História", date: "2026-12-30" })]}
      />,
    );

    expect(screen.getByText("none_this_day")).toBeTruthy();
    fireEvent.click(screen.getByText("jump_to_next"));
    expect(onSelectDay).toHaveBeenCalled();
    const jumped = onSelectDay.mock.calls[0][0] as Date;
    expect(jumped.getFullYear()).toBe(2026);
    expect(jumped.getMonth()).toBe(11);
    expect(jumped.getDate()).toBe(30);
  });
});

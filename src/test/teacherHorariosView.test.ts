import { describe, expect, it } from "vitest";
import { schedulesForTeacherProfile } from "@/lib/api/fetchHorariosDataset";

describe("Horário do professor", () => {
  it("mostra só as aulas do professor, em turmas diferentes", () => {
    const rows = [
      { id: "1", teacher_id: "prof-1", classroom_id: "turma-a" },
      { id: "2", teacher_id: "prof-2", classroom_id: "turma-a" },
      { id: "3", teacher_id: "prof-1", classroom_id: "turma-b" },
    ];

    expect(schedulesForTeacherProfile(rows, "prof-1").map((row) => row.id)).toEqual(["1", "3"]);
    expect(schedulesForTeacherProfile(rows, null)).toEqual([]);
  });
});

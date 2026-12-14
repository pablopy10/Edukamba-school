import { useMemo, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";

type StudentLite = { id: string; full_name: string };

type Props = {
  students: StudentLite[];
  selectedIds: string[];
  /** Alunos já no alvo «alunos específicos» — não devem aparecer no Excepto. */
  excludeFromListIds?: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
};

/** Multi-select «Excepto»: alunos a excluir da geração de cobranças. */
export function ChargeRuleExceptStudentsField({
  students,
  selectedIds,
  excludeFromListIds = [],
  onChange,
  disabled,
}: Props) {
  const [search, setSearch] = useState("");
  const blocked = useMemo(() => new Set(excludeFromListIds), [excludeFromListIds]);

  const pool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => !blocked.has(s.id))
      .filter((s) => !q || s.full_name.toLowerCase().includes(q));
  }, [students, blocked, search]);

  return (
    <div className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
      <div>
        <Label className="text-sm font-semibold">Excepto</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Opcional. Estes alunos não recebem cobranças geradas por esta regra.
        </p>
      </div>
      {students.length > 5 && (
        <Input
          type="search"
          placeholder="Pesquisar aluno…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-8 text-xs"
          disabled={disabled}
        />
      )}
      <ScrollArea className="h-36 rounded-md border border-border bg-background px-2 py-2">
        {pool.length === 0 ? (
          <p className="py-3 text-center text-xs text-muted-foreground">Sem alunos para excluir.</p>
        ) : (
          <div className="space-y-1.5 pr-2">
            {pool.map((s) => {
              const checked = selectedIds.includes(s.id);
              return (
                <label key={s.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={(v) => {
                      const on = v === true;
                      onChange(on ? [...selectedIds, s.id] : selectedIds.filter((id) => id !== s.id));
                    }}
                  />
                  <span>{s.full_name}</span>
                </label>
              );
            })}
          </div>
        )}
      </ScrollArea>
      <p className="text-xs text-muted-foreground">
        {selectedIds.length === 0
          ? "Nenhum aluno excluído."
          : `${selectedIds.length} aluno(s) em Excepto.`}
      </p>
    </div>
  );
}

-- Quadro de Honra visível a todos os membros da escola, sem abrir fichas de alunos.
-- Encarregados e alunos só lêem o perfil dos seus educandos / o próprio registo.

CREATE OR REPLACE FUNCTION public.get_school_honor_roll(
  p_academic_year_id uuid DEFAULT NULL,
  p_term_id uuid DEFAULT NULL
)
RETURNS TABLE (
  student_id uuid,
  full_name text,
  average numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  v_school := public.get_my_school();
  IF v_school IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.full_name,
    AVG(g.score)::numeric AS average
  FROM public.grades g
  JOIN public.students s ON s.id = g.student_id
  JOIN public.assessments a ON a.id = g.assessment_id
  WHERE s.school_id = v_school
    AND (p_academic_year_id IS NULL OR a.academic_year_id = p_academic_year_id)
    AND (
      p_term_id IS NULL
      OR a.term_id = p_term_id
      OR (
        a.term_id IS NULL
        AND a.date IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.academic_terms t
          WHERE t.id = p_term_id
            AND t.school_id = v_school
            AND a.date >= t.start_date
            AND a.date <= t.end_date
        )
      )
    )
  GROUP BY s.id, s.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_school_honor_roll(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_school_honor_roll(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION public.get_school_honor_roll(uuid, uuid) IS
  'Médias do Quadro de Honra: nome e média apenas, sem ficha do aluno.';

-- Alunos deixam de ler as fichas dos colegas; o quadro de honra usa a função acima.
DROP POLICY IF EXISTS "Students can view classmates of their school" ON public.students;

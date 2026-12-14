-- Remove motor de avaliação MED (MAC/NPP/NPT) e artefactos associados.

DROP FUNCTION IF EXISTS public.compute_med_term_average(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.med_round(numeric, text, integer);

DROP POLICY IF EXISTS "School manage med grading settings" ON public.med_grading_settings;
DROP TABLE IF EXISTS public.med_grading_settings;

ALTER TABLE public.assessments
  DROP COLUMN IF EXISTS med_component;

-- student_absence_risk deixava de depender de med_grading_settings
CREATE OR REPLACE FUNCTION public.student_absence_risk(p_student_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _max int := 20;
  _count int;
BEGIN
  SELECT COUNT(*)::int INTO _count
  FROM public.attendance a
  WHERE a.student_id = p_student_id
    AND a.status IN ('ABSENT', 'DISCIPLINARY');

  RETURN jsonb_build_object(
    'unjustified_absences', _count,
    'max_allowed', _max,
    'at_risk', _count >= _max,
    'remaining', GREATEST(_max - _count, 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.student_absence_risk(uuid) TO authenticated;

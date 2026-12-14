-- Impede planear aulas num turno diferente do período da turma (Manhã/Tarde/Noite).

CREATE OR REPLACE FUNCTION public.classroom_period_to_shift(_period text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  p text := lower(trim(translate(
    coalesce(_period, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇç',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'
  )));
BEGIN
  IF p = '' THEN
    RETURN NULL;
  END IF;
  IF p ~ '(manh|morning|matin)' THEN
    RETURN 'MORNING';
  END IF;
  IF p ~ '(tarde|afternoon)' OR (p ~ 'apres' AND (p ~ 'midi' OR p ~ 'midd')) THEN
    RETURN 'AFTERNOON';
  END IF;
  IF p ~ '(noite|evening|night|nuit|soir)' THEN
    RETURN 'EVENING';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_schedule_classroom_shift()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period text;
  v_shift text;
BEGIN
  IF NEW.classroom_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT c.period INTO v_period
  FROM public.classrooms c
  WHERE c.id = NEW.classroom_id;

  v_shift := public.classroom_period_to_shift(v_period);
  IF v_shift IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.shift IS DISTINCT FROM v_shift THEN
    RAISE EXCEPTION
      'A turma pertence ao período % — não é possível planear no turno %.',
      CASE v_shift
        WHEN 'MORNING' THEN 'Manhã'
        WHEN 'AFTERNOON' THEN 'Tarde'
        WHEN 'EVENING' THEN 'Noite'
        ELSE v_shift
      END,
      CASE NEW.shift
        WHEN 'MORNING' THEN 'Manhã'
        WHEN 'AFTERNOON' THEN 'Tarde'
        WHEN 'EVENING' THEN 'Noite'
        ELSE coalesce(NEW.shift::text, '(vazio)')
      END;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_schedule_classroom_shift ON public.schedules;
CREATE TRIGGER trg_enforce_schedule_classroom_shift
  BEFORE INSERT OR UPDATE OF classroom_id, shift
  ON public.schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_schedule_classroom_shift();

GRANT EXECUTE ON FUNCTION public.classroom_period_to_shift(text) TO authenticated;

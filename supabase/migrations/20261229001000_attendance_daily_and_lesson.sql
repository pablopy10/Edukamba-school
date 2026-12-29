-- Chamada diária (schedule_id nulo) e presença por aula (schedule_id preenchido).
-- A disciplina da aula vem do horário; a unicidade deixa de ser só aluno+dia.

ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES public.subjects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS attendance_subject_id_idx
  ON public.attendance (subject_id);

DROP INDEX IF EXISTS public.attendance_student_date_unique;
ALTER TABLE public.attendance DROP CONSTRAINT IF EXISTS attendance_student_date_unique;

CREATE UNIQUE INDEX IF NOT EXISTS attendance_student_date_daily_unique
  ON public.attendance (student_id, date)
  WHERE schedule_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS attendance_student_date_schedule_unique
  ON public.attendance (student_id, date, schedule_id)
  WHERE schedule_id IS NOT NULL;

UPDATE public.attendance a
SET subject_id = s.subject_id
FROM public.schedules s
WHERE a.schedule_id = s.id
  AND a.subject_id IS NULL
  AND s.subject_id IS NOT NULL;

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
  -- Conta dias distintos com falta injustificada, para chamada diária e aulas
  -- no mesmo dia não inflacionarem o risco.
  SELECT COUNT(DISTINCT a.date)::int INTO _count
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

CREATE OR REPLACE FUNCTION trg_notify_attendance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_parent_id   uuid;
  v_student_name text;
  v_classroom_name text;
  v_subject_name text;
  v_status_pt   text;
BEGIN
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status) THEN
    IF NEW.status IN ('LATE', 'ABSENT', 'DISCIPLINARY') THEN

      v_status_pt := CASE NEW.status::text
        WHEN 'ABSENT'       THEN 'Falta'
        WHEN 'LATE'         THEN 'Atraso'
        WHEN 'DISCIPLINARY' THEN 'Ocorr' || U&'\00EA' || 'ncia Disciplinar'
        ELSE NEW.status::text
      END;

      SELECT s.parent_id, s.full_name, c.name
        INTO v_parent_id, v_student_name, v_classroom_name
        FROM public.students s
        LEFT JOIN public.classrooms c ON c.id = s.classroom_id
       WHERE s.id = NEW.student_id;

      IF NEW.subject_id IS NOT NULL THEN
        SELECT name INTO v_subject_name
          FROM public.subjects
         WHERE id = NEW.subject_id;
      ELSIF NEW.schedule_id IS NOT NULL THEN
        SELECT sub.name INTO v_subject_name
          FROM public.schedules sch
          LEFT JOIN public.subjects sub ON sub.id = sch.subject_id
         WHERE sch.id = NEW.schedule_id;
      END IF;

      IF v_parent_id IS NOT NULL THEN
        INSERT INTO public.notifications
          (recipient_id, title, description, link, category, school_id)
        VALUES (
          v_parent_id,
          'Registo de Presen' || U&'\00E7' || 'a',
          'A presen' || U&'\00E7' || 'a de ' || v_student_name
            || COALESCE(' (' || v_classroom_name || ')', '')
            || COALESCE(' em ' || v_subject_name, '')
            || ' no dia ' || TO_CHAR(NEW.date::date, 'DD/MM/YYYY')
            || ' foi registada como: ' || v_status_pt,
          '/presencas',
          'ATTENDANCE',
          NEW.school_id
        );
      END IF;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.status IN ('LATE', 'ABSENT', 'DISCIPLINARY')
       AND NEW.status IN ('PRESENT', 'JUSTIFIED') THEN

      SELECT parent_id INTO v_parent_id
        FROM public.students WHERE id = NEW.student_id;

      IF v_parent_id IS NOT NULL THEN
        DELETE FROM public.notifications
         WHERE recipient_id = v_parent_id
           AND category = 'ATTENDANCE'
           AND school_id = NEW.school_id
           AND description LIKE '%' || TO_CHAR(NEW.date::date, 'DD/MM/YYYY') || '%'
           AND created_at >= NOW() - INTERVAL '24 hours';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Os blocos (school_time_slots) são por turno, sem dia da semana.
-- O gerador cruzava day_of_week e falhava sempre.

CREATE OR REPLACE FUNCTION public.generate_timetable_from_curriculum(
  p_classroom_id uuid,
  p_academic_year_id uuid DEFAULT NULL,
  p_overwrite boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _course_id uuid;
  _specialty_id uuid;
  _grade text;
  _year_id uuid;
  _period text;
  _shift text;
  _created int := 0;
  _skipped int := 0;
  _matrix int := 0;
  _errors jsonb := '[]'::jsonb;
  _row record;
  _slot record;
  _hours_left numeric;
  _teacher_id uuid;
  _day int;
  _start time;
  _end time;
  _slot_hours numeric;
  _slot_shift text;
BEGIN
  IF NOT public.auth_is_school_admin() THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  _school_id := public.get_my_school();

  SELECT course_id, specialty_id, grade_level, academic_year_id, period
  INTO _course_id, _specialty_id, _grade, _year_id, _period
  FROM public.classrooms
  WHERE id = p_classroom_id AND school_id = _school_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Turma não encontrada';
  END IF;

  _year_id := COALESCE(p_academic_year_id, _year_id);

  _period := lower(trim(coalesce(_period, '')));
  IF _period ~ '(manh|morning|matin)' THEN
    _shift := 'MORNING';
  ELSIF _period ~ '(tarde|afternoon|apres)' THEN
    _shift := 'AFTERNOON';
  ELSIF _period ~ '(noite|evening|night|nuit|soir)' THEN
    _shift := 'EVENING';
  ELSE
    _shift := 'MORNING';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.school_time_slots
    WHERE school_id = _school_id AND shift = _shift AND COALESCE(is_break, false) = false
  ) THEN
    RAISE EXCEPTION 'Não há blocos horários para este turno. Configure em Blocos da escola.';
  END IF;

  IF p_overwrite THEN
    DELETE FROM public.schedules
    WHERE classroom_id = p_classroom_id
      AND school_id = _school_id
      AND (academic_year_id IS NOT DISTINCT FROM _year_id OR academic_year_id IS NULL);
  END IF;

  FOR _row IN
    SELECT cm.subject_id, cm.weekly_hours, s.name AS subject_name
    FROM public.curriculum_matrix cm
    JOIN public.subjects s ON s.id = cm.subject_id
    WHERE cm.school_id = _school_id
      AND cm.grade_level = _grade
      AND (_course_id IS NULL OR cm.course_id = _course_id)
      AND (
        _specialty_id IS NULL
        OR cm.specialty_id IS NULL
        OR cm.specialty_id = _specialty_id
      )
      AND (
        cm.academic_year_id IS NULL
        OR _year_id IS NULL
        OR cm.academic_year_id = _year_id
      )
  LOOP
    _matrix := _matrix + 1;
    _hours_left := _row.weekly_hours;

    SELECT tch.profile_id INTO _teacher_id
    FROM public.teachers tch
    WHERE tch.school_id = _school_id
      AND tch.profile_id IS NOT NULL
      AND (tch.subject_id = _row.subject_id OR tch.subject_id IS NULL)
    ORDER BY CASE WHEN tch.subject_id = _row.subject_id THEN 0 ELSE 1 END
    LIMIT 1;

    IF _teacher_id IS NULL THEN
      SELECT p.id INTO _teacher_id
      FROM public.profiles p
      WHERE p.school_id = _school_id AND p.role = 'TEACHER'
      ORDER BY p.full_name
      LIMIT 1;
    END IF;

    FOR _slot IN
      SELECT d.day AS day_of_week, ts.start_time, ts.end_time, ts.shift
      FROM generate_series(1, 5) AS d(day)
      CROSS JOIN public.school_time_slots ts
      WHERE ts.school_id = _school_id
        AND ts.shift = _shift
        AND COALESCE(ts.is_break, false) = false
      ORDER BY d.day, ts.position, ts.start_time
    LOOP
      EXIT WHEN _hours_left <= 0;
      _day := _slot.day_of_week;
      _start := _slot.start_time;
      _end := _slot.end_time;
      _slot_shift := _slot.shift;
      _slot_hours := GREATEST(0.5, EXTRACT(EPOCH FROM (_end - _start)) / 3600.0);

      IF _teacher_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.teacher_availabilities ta
        WHERE ta.teacher_id = _teacher_id
          AND ta.day_of_week = _day
          AND ta.is_available = false
          AND ta.start_time < _end AND ta.end_time > _start
      ) THEN
        CONTINUE;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.schedules sch
        WHERE sch.classroom_id = p_classroom_id
          AND sch.day_of_week = _day
          AND sch.start_time < _end AND sch.end_time > _start
      ) THEN
        CONTINUE;
      END IF;

      IF _teacher_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.schedules sch
        WHERE sch.teacher_id = _teacher_id
          AND sch.day_of_week = _day
          AND sch.start_time < _end AND sch.end_time > _start
      ) THEN
        CONTINUE;
      END IF;

      BEGIN
        INSERT INTO public.schedules (
          school_id, classroom_id, subject_id, teacher_id, academic_year_id,
          day_of_week, start_time, end_time, shift
        ) VALUES (
          _school_id, p_classroom_id, _row.subject_id, _teacher_id, _year_id,
          _day, _start, _end, _slot_shift
        );
        _created := _created + 1;
        _hours_left := _hours_left - _slot_hours;
      EXCEPTION WHEN OTHERS THEN
        _skipped := _skipped + 1;
        _errors := _errors || jsonb_build_array(jsonb_build_object(
          'subject', _row.subject_name, 'error', SQLERRM
        ));
      END;
    END LOOP;

    IF _hours_left > 0.25 THEN
      _errors := _errors || jsonb_build_array(jsonb_build_object(
        'subject', _row.subject_name,
        'error', format('Faltam ~%s h semanais (blocos ou conflitos)', round(_hours_left::numeric, 1))
      ));
    END IF;
  END LOOP;

  IF _matrix = 0 THEN
    RAISE EXCEPTION 'Não há disciplinas na grelha curricular para o nível desta turma. Defina-as em Cursos.';
  END IF;

  RETURN jsonb_build_object('created', _created, 'skipped', _skipped, 'errors', _errors);
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_timetable_from_curriculum(uuid, uuid, boolean)
  TO authenticated;

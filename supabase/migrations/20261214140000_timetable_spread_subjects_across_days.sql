-- «Preencher horário»: distribuir a mesma disciplina por dias diferentes.
-- Regra: no máximo 1 bloco por dia na 1.ª passagem; 2.º bloco no mesmo dia só se
-- ainda faltarem horas depois de esgotar os outros dias (raro).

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
  _year_id uuid;
  _period text;
  _shift text;
  _created int := 0;
  _skipped int := 0;
  _subject_n int := 0;
  _errors jsonb := '[]'::jsonb;
  _row record;
  _slot record;
  _hours_left numeric;
  _hours_each numeric;
  _teacher_id uuid;
  _day int;
  _start time;
  _end time;
  _slot_hours numeric;
  _slot_shift text;
  _slots_count int;
  _subj_idx int := 0;
  _pass int;
  _day_offset int;
  _start_day int;
  _max_per_day int;
  _day_count int;
BEGIN
  PERFORM set_config('app.skip_schedule_notify', '1', true);

  IF NOT public.auth_is_school_admin() THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  _school_id := public.get_my_school();

  SELECT academic_year_id, period
  INTO _year_id, _period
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

  SELECT COUNT(*) INTO _slots_count
  FROM public.school_time_slots
  WHERE school_id = _school_id AND shift = _shift AND COALESCE(is_break, false) = false;

  IF _slots_count = 0 THEN
    RAISE EXCEPTION 'Configure primeiro os blocos horários (Botão «Blocos da escola»).';
  END IF;

  SELECT COUNT(*) INTO _subject_n
  FROM public.subjects
  WHERE school_id = _school_id;

  IF _subject_n = 0 THEN
    RAISE EXCEPTION 'Cadastre pelo menos uma disciplina em Disciplinas.';
  END IF;

  -- ~1–2 blocos/semana por disciplina (espalhados pelos dias)
  _hours_each := GREATEST(
    1.0,
    LEAST(2.0, round(((_slots_count * 5)::numeric / _subject_n) * 2) / 2.0)
  );

  IF p_overwrite THEN
    DELETE FROM public.schedules
    WHERE classroom_id = p_classroom_id
      AND school_id = _school_id
      AND (academic_year_id IS NOT DISTINCT FROM _year_id OR academic_year_id IS NULL);
  END IF;

  FOR _row IN
    SELECT s.id AS subject_id, s.name AS subject_name
    FROM public.subjects s
    WHERE s.school_id = _school_id
    ORDER BY s.name
  LOOP
    _hours_left := _hours_each;
    _subj_idx := _subj_idx + 1;
    -- Rodar o dia de partida para não concentrar tudo na segunda
    _start_day := 1 + ((_subj_idx - 1) % 5);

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

    -- Passagem 1: no máximo 1 bloco/dia. Passagem 2: até 2 (só se ainda faltar carga).
    FOR _pass IN 1..2 LOOP
      EXIT WHEN _hours_left <= 0;
      _max_per_day := _pass; -- 1 depois 2

      FOR _day_offset IN 0..4 LOOP
        EXIT WHEN _hours_left <= 0;
        _day := ((_start_day - 1 + _day_offset) % 5) + 1;

        SELECT COUNT(*) INTO _day_count
        FROM public.schedules sch
        WHERE sch.classroom_id = p_classroom_id
          AND sch.subject_id = _row.subject_id
          AND sch.day_of_week = _day
          AND (sch.academic_year_id IS NOT DISTINCT FROM _year_id OR sch.academic_year_id IS NULL);

        IF _day_count >= _max_per_day THEN
          CONTINUE;
        END IF;

        -- Primeiro bloco livre desse dia (turma + professor)
        _start := NULL;
        _end := NULL;
        _slot_shift := NULL;

        FOR _slot IN
          SELECT ts.start_time, ts.end_time, ts.shift
          FROM public.school_time_slots ts
          WHERE ts.school_id = _school_id
            AND ts.shift = _shift
            AND COALESCE(ts.is_break, false) = false
          ORDER BY ts.position, ts.start_time
        LOOP
          IF EXISTS (
            SELECT 1 FROM public.schedules sch
            WHERE sch.classroom_id = p_classroom_id
              AND sch.day_of_week = _day
              AND sch.start_time < _slot.end_time AND sch.end_time > _slot.start_time
          ) THEN
            CONTINUE;
          END IF;

          IF _teacher_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.schedules sch
            WHERE sch.teacher_id = _teacher_id
              AND sch.day_of_week = _day
              AND sch.start_time < _slot.end_time AND sch.end_time > _slot.start_time
          ) THEN
            CONTINUE;
          END IF;

          _start := _slot.start_time;
          _end := _slot.end_time;
          _slot_shift := _slot.shift;
          EXIT;
        END LOOP;

        IF _start IS NULL THEN
          CONTINUE;
        END IF;

        _slot_hours := GREATEST(0.5, EXTRACT(EPOCH FROM (_end - _start)) / 3600.0);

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
    END LOOP;
  END LOOP;

  IF _created = 0 THEN
    RAISE EXCEPTION 'Não foi possível criar aulas. Os blocos desta turma já estão ocupados — marque «Substituir horário» ou limpe a grelha.';
  END IF;

  RETURN jsonb_build_object('created', _created, 'skipped', _skipped, 'errors', _errors);
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_timetable_from_curriculum(uuid, uuid, boolean)
  TO authenticated;

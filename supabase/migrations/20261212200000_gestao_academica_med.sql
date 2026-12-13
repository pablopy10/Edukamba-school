-- Gestão Académica & Pedagógica (MED Angola): currículo, horários, diário, motor MED, faltas/ocorrências.

-- ─── 1. Currículo: especialidades + matriz de cargas ─────────────────────────

CREATE TABLE IF NOT EXISTS public.course_specialties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT course_specialties_name_not_empty CHECK (char_length(trim(name)) > 0)
);

CREATE INDEX IF NOT EXISTS course_specialties_school_idx ON public.course_specialties (school_id);
CREATE INDEX IF NOT EXISTS course_specialties_course_idx ON public.course_specialties (course_id);

CREATE TABLE IF NOT EXISTS public.curriculum_matrix (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  specialty_id uuid REFERENCES public.course_specialties(id) ON DELETE SET NULL,
  grade_level text NOT NULL,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  weekly_hours numeric(4,1) NOT NULL DEFAULT 1
    CHECK (weekly_hours > 0 AND weekly_hours <= 40),
  is_mandatory boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT curriculum_matrix_unique UNIQUE NULLS NOT DISTINCT (
    school_id, academic_year_id, course_id, specialty_id, grade_level, subject_id
  )
);

CREATE INDEX IF NOT EXISTS curriculum_matrix_school_idx ON public.curriculum_matrix (school_id, grade_level);
CREATE INDEX IF NOT EXISTS curriculum_matrix_subject_idx ON public.curriculum_matrix (subject_id);

ALTER TABLE public.classrooms
  ADD COLUMN IF NOT EXISTS specialty_id uuid REFERENCES public.course_specialties(id) ON DELETE SET NULL;

ALTER TABLE public.course_specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_matrix ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage course specialties" ON public.course_specialties;
CREATE POLICY "School manage course specialties"
ON public.course_specialties FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

DROP POLICY IF EXISTS "School manage curriculum matrix" ON public.curriculum_matrix;
CREATE POLICY "School manage curriculum matrix"
ON public.curriculum_matrix FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

-- ─── 2. Salas + disponibilidade + geração de horário ───────────────────────

CREATE TABLE IF NOT EXISTS public.school_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name text NOT NULL,
  room_type text NOT NULL DEFAULT 'classroom'
    CHECK (room_type IN ('classroom', 'lab', 'sports', 'library', 'other')),
  capacity integer,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_rooms_name_unique UNIQUE (school_id, name)
);

CREATE INDEX IF NOT EXISTS school_rooms_school_idx ON public.school_rooms (school_id);

ALTER TABLE public.schedules
  ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.school_rooms(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.teacher_availabilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time time NOT NULL,
  end_time time NOT NULL,
  is_available boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teacher_avail_time CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS teacher_availabilities_teacher_idx
  ON public.teacher_availabilities (teacher_id, day_of_week);

ALTER TABLE public.school_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_availabilities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage rooms" ON public.school_rooms;
CREATE POLICY "School manage rooms"
ON public.school_rooms FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

DROP POLICY IF EXISTS "School manage teacher availabilities" ON public.teacher_availabilities;
CREATE POLICY "School manage teacher availabilities"
ON public.teacher_availabilities FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

-- Greedy timetable generator from curriculum weekly hours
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
  _created int := 0;
  _skipped int := 0;
  _errors jsonb := '[]'::jsonb;
  _row record;
  _slot record;
  _hours_left numeric;
  _teacher_id uuid;
  _room_id uuid;
  _room_name text;
  _day int;
  _start time;
  _end time;
  _slot_hours numeric;
BEGIN
  IF NOT public.auth_is_school_admin() THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  _school_id := public.get_my_school();

  SELECT course_id, specialty_id, grade_level, academic_year_id
  INTO _course_id, _specialty_id, _grade, _year_id
  FROM public.classrooms
  WHERE id = p_classroom_id AND school_id = _school_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Turma não encontrada';
  END IF;

  _year_id := COALESCE(p_academic_year_id, _year_id);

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
      AND cm.course_id = _course_id
      AND cm.grade_level = _grade
      AND (cm.specialty_id IS NOT DISTINCT FROM _specialty_id OR cm.specialty_id IS NULL)
      AND (cm.academic_year_id IS NOT DISTINCT FROM _year_id OR cm.academic_year_id IS NULL)
  LOOP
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

    SELECT r.id, r.name INTO _room_id, _room_name
    FROM public.school_rooms r
    WHERE r.school_id = _school_id AND r.is_active
    ORDER BY CASE WHEN r.room_type = 'lab' AND lower(_row.subject_name) LIKE '%lab%' THEN 0 ELSE 1 END, r.name
    LIMIT 1;

    FOR _slot IN
      SELECT day_of_week, start_time, end_time
      FROM public.school_time_slots
      WHERE school_id = _school_id AND COALESCE(is_break, false) = false
      ORDER BY day_of_week, start_time
    LOOP
      EXIT WHEN _hours_left <= 0;
      _day := _slot.day_of_week;
      _start := _slot.start_time;
      _end := _slot.end_time;
      _slot_hours := GREATEST(0.5, EXTRACT(EPOCH FROM (_end - _start)) / 3600.0);

      -- Skip if teacher marked unavailable
      IF _teacher_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.teacher_availabilities ta
        WHERE ta.teacher_id = _teacher_id
          AND ta.day_of_week = _day
          AND ta.is_available = false
          AND ta.start_time < _end AND ta.end_time > _start
      ) THEN
        CONTINUE;
      END IF;

      -- Skip if slot already used by this classroom
      IF EXISTS (
        SELECT 1 FROM public.schedules sch
        WHERE sch.classroom_id = p_classroom_id
          AND sch.day_of_week = _day
          AND sch.start_time < _end AND sch.end_time > _start
      ) THEN
        CONTINUE;
      END IF;

      BEGIN
        INSERT INTO public.schedules (
          school_id, classroom_id, subject_id, teacher_id, academic_year_id,
          day_of_week, start_time, end_time, room, room_id, shift
        ) VALUES (
          _school_id, p_classroom_id, _row.subject_id, _teacher_id, _year_id,
          _day, _start, _end, _room_name, _room_id,
          CASE WHEN _start < time '12:00' THEN 'MORNING'
               WHEN _start < time '18:00' THEN 'AFTERNOON'
               ELSE 'EVENING' END
        );
        _created := _created + 1;
        _hours_left := _hours_left - _slot_hours;
      EXCEPTION WHEN OTHERS THEN
        _skipped := _skipped + 1;
        _errors := _errors || jsonb_build_array(jsonb_build_object(
          'subject_id', _row.subject_id, 'error', SQLERRM
        ));
      END;
    END LOOP;

    IF _hours_left > 0.25 THEN
      _errors := _errors || jsonb_build_array(jsonb_build_object(
        'subject_id', _row.subject_id,
        'subject_name', _row.subject_name,
        'error', format('Faltam ~%s h semanais por falta de slots/conflitos', round(_hours_left::numeric, 1))
      ));
    END IF;
  END LOOP;

  RETURN jsonb_build_object('created', _created, 'skipped', _skipped, 'errors', _errors);
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_timetable_from_curriculum(uuid, uuid, boolean)
  TO authenticated;

-- ─── 3. Programa curricular + planos + cumprimento ─────────────────────────

CREATE TABLE IF NOT EXISTS public.program_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  curriculum_matrix_id uuid REFERENCES public.curriculum_matrix(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  grade_level text,
  title text NOT NULL,
  planned_hours numeric(6,1) NOT NULL DEFAULT 1 CHECK (planned_hours > 0),
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT program_topics_title_not_empty CHECK (char_length(trim(title)) > 0)
);

CREATE INDEX IF NOT EXISTS program_topics_subject_idx ON public.program_topics (subject_id, sort_order);

CREATE TABLE IF NOT EXISTS public.lesson_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  classroom_id uuid REFERENCES public.classrooms(id) ON DELETE SET NULL,
  program_topic_id uuid REFERENCES public.program_topics(id) ON DELETE SET NULL,
  teacher_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  title text NOT NULL,
  objectives text,
  activities text,
  resources text,
  planned_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.subject_lesson_logs
  ADD COLUMN IF NOT EXISTS program_topic_id uuid REFERENCES public.program_topics(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lesson_plan_id uuid REFERENCES public.lesson_plans(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS hours_taught numeric(4,1) DEFAULT 1;

ALTER TABLE public.program_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage program topics" ON public.program_topics;
CREATE POLICY "School manage program topics"
ON public.program_topics FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

DROP POLICY IF EXISTS "School manage lesson plans" ON public.lesson_plans;
CREATE POLICY "School manage lesson plans"
ON public.lesson_plans FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

CREATE OR REPLACE FUNCTION public.program_coverage_for_subject(
  p_subject_id uuid,
  p_classroom_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH topics AS (
    SELECT id, title, planned_hours, sort_order
    FROM public.program_topics
    WHERE subject_id = p_subject_id
      AND school_id = public.get_my_school()
  ),
  taught AS (
    SELECT program_topic_id, COALESCE(SUM(COALESCE(hours_taught, 1)), 0) AS hours
    FROM public.subject_lesson_logs
    WHERE subject_id = p_subject_id
      AND school_id = public.get_my_school()
      AND (p_classroom_id IS NULL OR classroom_id = p_classroom_id)
      AND program_topic_id IS NOT NULL
    GROUP BY program_topic_id
  )
  SELECT jsonb_build_object(
    'planned_hours', COALESCE((SELECT SUM(planned_hours) FROM topics), 0),
    'taught_hours', COALESCE((SELECT SUM(hours) FROM taught), 0),
    'topics', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id,
        'title', t.title,
        'planned_hours', t.planned_hours,
        'taught_hours', COALESCE(h.hours, 0),
        'pct', CASE WHEN t.planned_hours > 0
          THEN round((COALESCE(h.hours, 0) / t.planned_hours) * 100)
          ELSE 0 END
      ) ORDER BY t.sort_order)
      FROM topics t
      LEFT JOIN taught h ON h.program_topic_id = t.id
    ), '[]'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION public.program_coverage_for_subject(uuid, uuid) TO authenticated;

-- ─── 4. Motor MED (MAC · NPP · NPT · exames) ────────────────────────────────

CREATE TABLE IF NOT EXISTS public.med_grading_settings (
  school_id uuid PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  mac_weight numeric(5,2) NOT NULL DEFAULT 40 CHECK (mac_weight >= 0),
  npp_weight numeric(5,2) NOT NULL DEFAULT 30 CHECK (npp_weight >= 0),
  npt_weight numeric(5,2) NOT NULL DEFAULT 30 CHECK (npt_weight >= 0),
  exam_weight numeric(5,2) NOT NULL DEFAULT 100 CHECK (exam_weight >= 0),
  pass_threshold numeric(5,2) NOT NULL DEFAULT 10,
  round_mode text NOT NULL DEFAULT 'half_up'
    CHECK (round_mode IN ('half_up', 'half_even', 'floor', 'ceil', 'none')),
  round_decimals integer NOT NULL DEFAULT 1 CHECK (round_decimals BETWEEN 0 AND 2),
  max_unjustified_absences integer NOT NULL DEFAULT 20,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT med_component_weights CHECK (mac_weight + npp_weight + npt_weight > 0)
);

ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS med_component text
    CHECK (med_component IS NULL OR med_component IN ('MAC', 'NPP', 'NPT', 'EXAM', 'RECUPERACAO', 'ESPECIAL'));

ALTER TABLE public.med_grading_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage med grading settings" ON public.med_grading_settings;
CREATE POLICY "School manage med grading settings"
ON public.med_grading_settings FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_admin());

CREATE OR REPLACE FUNCTION public.med_round(p_value numeric, p_mode text, p_decimals integer)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  _f numeric;
  _m numeric;
BEGIN
  IF p_mode = 'none' OR p_value IS NULL THEN
    RETURN p_value;
  END IF;
  _f := power(10::numeric, COALESCE(p_decimals, 1));
  IF p_mode = 'floor' THEN
    RETURN floor(p_value * _f) / _f;
  ELSIF p_mode = 'ceil' THEN
    RETURN ceil(p_value * _f) / _f;
  ELSIF p_mode = 'half_even' THEN
    -- banker's rounding approximation via round()
    RETURN round(p_value * _f) / _f;
  ELSE
    -- half_up
    RETURN trunc(p_value * _f + 0.5 * sign(p_value)) / _f;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_med_term_average(
  p_student_id uuid,
  p_subject_id uuid,
  p_term_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _settings public.med_grading_settings%ROWTYPE;
  _mac numeric;
  _npp numeric;
  _npt numeric;
  _exam numeric;
  _recup numeric;
  _especial numeric;
  _mt numeric;
  _final numeric;
  _w_mac numeric;
  _w_npp numeric;
  _w_npt numeric;
BEGIN
  _school_id := public.get_my_school();
  SELECT * INTO _settings FROM public.med_grading_settings WHERE school_id = _school_id;
  IF NOT FOUND THEN
    _settings.mac_weight := 40;
    _settings.npp_weight := 30;
    _settings.npt_weight := 30;
    _settings.pass_threshold := 10;
    _settings.round_mode := 'half_up';
    _settings.round_decimals := 1;
  END IF;

  SELECT AVG(g.score) INTO _mac
  FROM public.grades g
  JOIN public.assessments a ON a.id = g.assessment_id
  WHERE g.student_id = p_student_id AND a.subject_id = p_subject_id AND a.term_id = p_term_id
    AND COALESCE(a.med_component, CASE
      WHEN lower(COALESCE(a.type, '')) IN ('continua', 'mac') THEN 'MAC'
      ELSE NULL END) = 'MAC';

  SELECT AVG(g.score) INTO _npp
  FROM public.grades g
  JOIN public.assessments a ON a.id = g.assessment_id
  WHERE g.student_id = p_student_id AND a.subject_id = p_subject_id AND a.term_id = p_term_id
    AND COALESCE(a.med_component, CASE
      WHEN lower(COALESCE(a.type, '')) IN ('teste', 'trabalho', 'npp') THEN 'NPP'
      ELSE NULL END) = 'NPP';

  SELECT AVG(g.score) INTO _npt
  FROM public.grades g
  JOIN public.assessments a ON a.id = g.assessment_id
  WHERE g.student_id = p_student_id AND a.subject_id = p_subject_id AND a.term_id = p_term_id
    AND COALESCE(a.med_component, CASE
      WHEN lower(COALESCE(a.type, '')) IN ('oral', 'npt') THEN 'NPT'
      ELSE NULL END) = 'NPT';

  SELECT AVG(g.score) INTO _exam
  FROM public.grades g
  JOIN public.assessments a ON a.id = g.assessment_id
  WHERE g.student_id = p_student_id AND a.subject_id = p_subject_id AND a.term_id = p_term_id
    AND COALESCE(a.med_component, CASE
      WHEN lower(COALESCE(a.type, '')) = 'exame' THEN 'EXAM'
      ELSE NULL END) = 'EXAM';

  SELECT AVG(g.score) INTO _recup
  FROM public.grades g
  JOIN public.assessments a ON a.id = g.assessment_id
  WHERE g.student_id = p_student_id AND a.subject_id = p_subject_id AND a.term_id = p_term_id
    AND a.med_component = 'RECUPERACAO';

  SELECT AVG(g.score) INTO _especial
  FROM public.grades g
  JOIN public.assessments a ON a.id = g.assessment_id
  WHERE g.student_id = p_student_id AND a.subject_id = p_subject_id AND a.term_id = p_term_id
    AND a.med_component = 'ESPECIAL';

  _w_mac := _settings.mac_weight;
  _w_npp := _settings.npp_weight;
  _w_npt := _settings.npt_weight;

  IF _mac IS NULL AND _npp IS NULL AND _npt IS NULL THEN
    -- Fallback: arithmetic mean of all grades in term/subject
    SELECT AVG(g.score) INTO _mt
    FROM public.grades g
    JOIN public.assessments a ON a.id = g.assessment_id
    WHERE g.student_id = p_student_id AND a.subject_id = p_subject_id AND a.term_id = p_term_id;
  ELSE
    _mt := (
      COALESCE(_mac, 0) * _w_mac +
      COALESCE(_npp, 0) * _w_npp +
      COALESCE(_npt, 0) * _w_npt
    ) / NULLIF(
      (CASE WHEN _mac IS NULL THEN 0 ELSE _w_mac END) +
      (CASE WHEN _npp IS NULL THEN 0 ELSE _w_npp END) +
      (CASE WHEN _npt IS NULL THEN 0 ELSE _w_npt END)
    , 0);
  END IF;

  _mt := public.med_round(_mt, _settings.round_mode, _settings.round_decimals);

  -- Final: if exam exists, (MT + Exam)/2 style; else MT; recurso/especial override when present
  IF _especial IS NOT NULL THEN
    _final := public.med_round(_especial, _settings.round_mode, _settings.round_decimals);
  ELSIF _recup IS NOT NULL THEN
    _final := public.med_round(GREATEST(_mt, _recup), _settings.round_mode, _settings.round_decimals);
  ELSIF _exam IS NOT NULL AND _mt IS NOT NULL THEN
    _final := public.med_round((_mt + _exam) / 2.0, _settings.round_mode, _settings.round_decimals);
  ELSE
    _final := _mt;
  END IF;

  RETURN jsonb_build_object(
    'mac', _mac,
    'npp', _npp,
    'npt', _npt,
    'exam', _exam,
    'recuperacao', _recup,
    'especial', _especial,
    'mt', _mt,
    'final', _final,
    'passed', CASE WHEN _final IS NULL THEN NULL ELSE _final >= _settings.pass_threshold END,
    'pass_threshold', _settings.pass_threshold,
    'weights', jsonb_build_object('mac', _w_mac, 'npp', _w_npp, 'npt', _w_npt)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.compute_med_term_average(uuid, uuid, uuid) TO authenticated;

-- ─── 5. Assiduidade por tempo + ocorrências + alerta faltas ─────────────────

ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS schedule_id uuid REFERENCES public.schedules(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS justification_file_url text;

CREATE TABLE IF NOT EXISTS public.student_discipline_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  record_type text NOT NULL
    CHECK (record_type IN ('praise', 'warning', 'suspension', 'note')),
  title text NOT NULL,
  description text,
  occurred_on date NOT NULL DEFAULT CURRENT_DATE,
  suspension_days integer,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_discipline_title_not_empty CHECK (char_length(trim(title)) > 0)
);

CREATE INDEX IF NOT EXISTS student_discipline_student_idx
  ON public.student_discipline_records (student_id, occurred_on DESC);

ALTER TABLE public.student_discipline_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage student discipline" ON public.student_discipline_records;
CREATE POLICY "School manage student discipline"
ON public.student_discipline_records FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

DROP POLICY IF EXISTS "Parents read own children discipline" ON public.student_discipline_records;
CREATE POLICY "Parents read own children discipline"
ON public.student_discipline_records FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_id AND s.parent_id = auth.uid()
  )
);

CREATE OR REPLACE FUNCTION public.student_absence_risk(p_student_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _max int;
  _count int;
  _school_id uuid;
BEGIN
  SELECT school_id INTO _school_id FROM public.students WHERE id = p_student_id;
  SELECT COALESCE(max_unjustified_absences, 20) INTO _max
  FROM public.med_grading_settings WHERE school_id = _school_id;
  IF _max IS NULL THEN _max := 20; END IF;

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

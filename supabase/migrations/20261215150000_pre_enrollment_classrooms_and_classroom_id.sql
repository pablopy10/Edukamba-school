-- Pré-inscrição pública: listar turmas do ano activo + gravar desired_classroom_id.

CREATE OR REPLACE FUNCTION public.get_public_pre_enrollment_options(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _school_name text;
  _year_id uuid;
  _year_label text;
  _classrooms jsonb;
BEGIN
  IF p_slug IS NULL OR length(trim(p_slug)) < 2 THEN
    RETURN NULL;
  END IF;

  SELECT w.school_id, s.name
  INTO _school_id, _school_name
  FROM public.school_websites w
  INNER JOIN public.schools s ON s.id = w.school_id
  WHERE w.slug = lower(trim(p_slug)) AND w.is_published = true
  LIMIT 1;

  IF _school_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT ay.id, ay.label
  INTO _year_id, _year_label
  FROM public.academic_years ay
  WHERE ay.school_id = _school_id AND ay.is_active = true
  ORDER BY ay.start_date DESC
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'grade_level', c.grade_level,
      'period', c.period
    )
    ORDER BY c.name
  ), '[]'::jsonb)
  INTO _classrooms
  FROM public.classrooms c
  WHERE c.school_id = _school_id
    AND (_year_id IS NULL OR c.academic_year_id = _year_id);

  RETURN jsonb_build_object(
    'school_id', _school_id,
    'school_name', _school_name,
    'academic_year_id', _year_id,
    'academic_year_label', _year_label,
    'classrooms', _classrooms
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_pre_enrollment_options(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_pre_enrollment_options(text) TO anon, authenticated;

DROP FUNCTION IF EXISTS public.submit_school_application(
  text, text, text, text, text, text, date, text, text, text, text, uuid
);

CREATE OR REPLACE FUNCTION public.submit_school_application(
  p_slug text,
  p_parent_name text,
  p_parent_phone text,
  p_student_name text,
  p_parent_email text DEFAULT NULL,
  p_parent_tax_id text DEFAULT NULL,
  p_student_birth_date date DEFAULT NULL,
  p_student_gender text DEFAULT NULL,
  p_desired_grade text DEFAULT NULL,
  p_desired_shift text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_academic_year_id uuid DEFAULT NULL,
  p_desired_classroom_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _fee numeric(14,2);
  _app public.applications%ROWTYPE;
  _lead_id uuid;
  _year_id uuid;
  _classroom_id uuid;
  _classroom_name text;
  _classroom_period text;
  _grade text;
  _shift text;
BEGIN
  IF p_slug IS NULL OR length(trim(p_slug)) < 2 THEN
    RAISE EXCEPTION 'slug inválido';
  END IF;
  IF p_parent_name IS NULL OR length(trim(p_parent_name)) < 2 THEN
    RAISE EXCEPTION 'Nome do encarregado obrigatório';
  END IF;
  IF p_parent_phone IS NULL OR length(trim(p_parent_phone)) < 6 THEN
    RAISE EXCEPTION 'Telefone do encarregado obrigatório';
  END IF;
  IF p_student_name IS NULL OR length(trim(p_student_name)) < 2 THEN
    RAISE EXCEPTION 'Nome do aluno obrigatório';
  END IF;

  SELECT w.school_id INTO _school_id
  FROM public.school_websites w
  WHERE w.slug = lower(trim(p_slug)) AND w.is_published = true
  LIMIT 1;

  IF _school_id IS NULL THEN
    RAISE EXCEPTION 'Escola não encontrada ou site não publicado';
  END IF;

  SELECT ay.id INTO _year_id
  FROM public.academic_years ay
  WHERE ay.school_id = _school_id AND ay.is_active = true
  ORDER BY ay.start_date DESC
  LIMIT 1;

  _year_id := COALESCE(p_academic_year_id, _year_id);
  _grade := NULLIF(trim(COALESCE(p_desired_grade, '')), '');
  _shift := NULLIF(trim(COALESCE(p_desired_shift, '')), '');
  _classroom_id := NULL;

  IF p_desired_classroom_id IS NOT NULL THEN
    SELECT c.id, c.name, c.period
    INTO _classroom_id, _classroom_name, _classroom_period
    FROM public.classrooms c
    WHERE c.id = p_desired_classroom_id
      AND c.school_id = _school_id
      AND (_year_id IS NULL OR c.academic_year_id = _year_id)
    LIMIT 1;

    IF _classroom_id IS NULL THEN
      RAISE EXCEPTION 'Turma inválida para o ano lectivo activo';
    END IF;

    _grade := _classroom_name;
    IF _shift IS NULL AND _classroom_period IN ('Manhã', 'Tarde', 'Integral') THEN
      _shift := _classroom_period;
    END IF;
  END IF;

  SELECT COALESCE(
    NULLIF((s.settings->>'enrollment_fee_new')::numeric, 0),
    0
  )
  INTO _fee
  FROM public.schools s
  WHERE s.id = _school_id;

  INSERT INTO public.school_leads (
    school_id, source, parent_name, parent_phone, parent_email,
    student_name, desired_grade, desired_shift, notes, status
  ) VALUES (
    _school_id, 'website_form', trim(p_parent_name), trim(p_parent_phone),
    NULLIF(trim(COALESCE(p_parent_email, '')), ''),
    trim(p_student_name), _grade, _shift,
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    'pre_matricula'
  )
  RETURNING id INTO _lead_id;

  INSERT INTO public.applications (
    school_id, lead_id, academic_year_id, desired_classroom_id,
    parent_name, parent_phone, parent_email, parent_tax_id,
    student_name, student_birth_date, student_gender,
    desired_grade, desired_shift, notes, fee_amount, status
  ) VALUES (
    _school_id, _lead_id, _year_id, _classroom_id,
    trim(p_parent_name), trim(p_parent_phone),
    NULLIF(trim(COALESCE(p_parent_email, '')), ''),
    NULLIF(trim(COALESCE(p_parent_tax_id, '')), ''),
    trim(p_student_name), p_student_birth_date,
    NULLIF(trim(COALESCE(p_student_gender, '')), ''),
    _grade, _shift,
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    _fee, 'submitted'
  )
  RETURNING * INTO _app;

  RETURN jsonb_build_object(
    'id', _app.id,
    'public_token', _app.public_token,
    'fee_amount', _app.fee_amount,
    'status', _app.status,
    'school_id', _app.school_id,
    'student_name', _app.student_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_school_application(
  text, text, text, text, text, text, date, text, text, text, text, uuid, uuid
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_school_application(
  text, text, text, text, text, text, date, text, text, text, text, uuid, uuid
) TO anon, authenticated;

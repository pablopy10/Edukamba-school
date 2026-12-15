-- Pré-inscrição: aceitar/rejeitar com matrícula PENDING; emails CTA do site (settings);
-- notificação no portal + email para o endereço configurado por tipo de CTA.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS delivery_email text;

COMMENT ON COLUMN public.notifications.delivery_email IS
  'Se preenchido, notifications-email envia para este endereço (ex.: email CTA da escola) em vez do email do recipient.';

-- ─── Helper: notificar staff (portal) + 1 email para o endereço CTA ───────────

CREATE OR REPLACE FUNCTION public.notify_school_website_cta(
  p_school_id uuid,
  p_kind text,
  p_title text,
  p_description text,
  p_link text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _settings jsonb;
  _cta_email text;
  _settings_key text;
  _category text;
  _staff record;
  _first_staff uuid;
BEGIN
  IF p_school_id IS NULL OR p_title IS NULL OR length(trim(p_title)) < 2 THEN
    RETURN;
  END IF;

  _category := CASE lower(trim(COALESCE(p_kind, '')))
    WHEN 'pre_enrollment' THEN 'WEBSITE_PRE_ENROLLMENT'
    WHEN 'info' THEN 'WEBSITE_INFO'
    WHEN 'visit' THEN 'WEBSITE_VISIT'
    ELSE 'WEBSITE_INFO'
  END;

  _settings_key := CASE lower(trim(COALESCE(p_kind, '')))
    WHEN 'pre_enrollment' THEN 'notify_email_pre_enrollment'
    WHEN 'info' THEN 'notify_email_info_request'
    WHEN 'visit' THEN 'notify_email_visit_request'
    ELSE 'notify_email_info_request'
  END;

  SELECT COALESCE(s.settings, '{}'::jsonb) INTO _settings
  FROM public.schools s
  WHERE s.id = p_school_id;

  _cta_email := nullif(lower(trim(COALESCE(_settings ->> _settings_key, ''))), '');
  IF _cta_email IS NOT NULL AND _cta_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    _cta_email := NULL;
  END IF;

  _first_staff := NULL;
  FOR _staff IN
    SELECT id
    FROM public.profiles
    WHERE school_id = p_school_id
      AND COALESCE(is_active, true) = true
      AND role = ANY (ARRAY[
        'ADMIN'::public.user_role,
        'DIRECTOR'::public.user_role,
        'SECRETARY'::public.user_role,
        'RECEPTIONIST'::public.user_role
      ])
  LOOP
    IF _first_staff IS NULL THEN
      _first_staff := _staff.id;
    END IF;
    -- Portal (+ push); email pessoal é ignorado na edge function para esta categoria.
    INSERT INTO public.notifications (
      recipient_id, school_id, category, title, description, link, status
    ) VALUES (
      _staff.id,
      p_school_id,
      'website_cta_portal',
      p_title,
      p_description,
      p_link,
      'unread'
    );
  END LOOP;

  IF _cta_email IS NOT NULL AND _first_staff IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id, school_id, category, title, description, link, status, delivery_email
    ) VALUES (
      _first_staff,
      p_school_id,
      _category,
      p_title,
      p_description,
      p_link,
      'unread',
      _cta_email
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_school_website_cta(uuid, text, text, text, text) FROM PUBLIC;

-- ─── Leads (info / visita): portal + email CTA ────────────────────────────────

CREATE OR REPLACE FUNCTION public.submit_school_lead(
  p_slug text,
  p_source text,
  p_parent_name text,
  p_parent_phone text,
  p_parent_email text DEFAULT NULL,
  p_student_name text DEFAULT NULL,
  p_desired_grade text DEFAULT NULL,
  p_desired_shift text DEFAULT NULL,
  p_preferred_visit_date timestamptz DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_utm_source text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _w public.school_websites%ROWTYPE;
  _phone text;
  _name text;
  _source text;
  _shift text;
  _recent int;
  _lead_id uuid;
  _welcome text;
  _msg text;
  _kind text;
  _title text;
  _desc text;
  _link text;
BEGIN
  IF p_slug IS NULL OR length(trim(p_slug)) < 2 THEN
    RAISE EXCEPTION 'Site inválido';
  END IF;

  SELECT * INTO _w
  FROM public.school_websites
  WHERE slug = lower(trim(p_slug)) AND is_published = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Site não publicado';
  END IF;

  _name := left(trim(COALESCE(p_parent_name, '')), 120);
  _phone := regexp_replace(trim(COALESCE(p_parent_phone, '')), '[^0-9+]', '', 'g');
  IF length(_name) < 2 OR length(_phone) < 8 THEN
    RAISE EXCEPTION 'Nome e telefone são obrigatórios';
  END IF;

  _source := COALESCE(nullif(trim(p_source), ''), 'website_form');
  IF _source NOT IN ('website_form', 'website_visit_schedule', 'whatsapp', 'manual') THEN
    _source := 'website_form';
  END IF;

  _shift := nullif(trim(COALESCE(p_desired_shift, '')), '');
  IF _shift IS NOT NULL AND _shift NOT IN ('Manhã', 'Tarde', 'Integral') THEN
    _shift := NULL;
  END IF;

  SELECT count(*)::int INTO _recent
  FROM public.school_leads
  WHERE school_id = _w.school_id
    AND parent_phone = _phone
    AND created_at > now() - interval '1 hour';

  IF _recent >= 5 THEN
    RAISE EXCEPTION 'Demasiados pedidos. Tente mais tarde.';
  END IF;

  _welcome := COALESCE(_w.whatsapp_welcome_template,
    'Olá {{parent_name}}! Obrigado pelo interesse na nossa escola. Em breve entraremos em contacto sobre {{desired_grade}}.');
  _msg := replace(replace(_welcome, '{{parent_name}}', _name), '{{desired_grade}}', COALESCE(nullif(trim(p_desired_grade), ''), 'a classe pretendida'));

  IF COALESCE(_w.auto_whatsapp_reply, true) THEN
    IF p_notes IS NULL OR length(trim(p_notes)) = 0 THEN
      p_notes := 'Mensagem de boas-vindas sugerida: ' || _msg;
    ELSE
      p_notes := trim(p_notes) || E'\n\nMensagem de boas-vindas sugerida: ' || _msg;
    END IF;
  END IF;

  INSERT INTO public.school_leads (
    school_id, source, parent_name, parent_phone, parent_email,
    student_name, desired_grade, desired_shift, preferred_visit_date,
    notes, status, utm_source, welcome_message
  ) VALUES (
    _w.school_id, _source, _name, _phone, nullif(trim(COALESCE(p_parent_email, '')), ''),
    nullif(trim(COALESCE(p_student_name, '')), ''),
    nullif(trim(COALESCE(p_desired_grade, '')), ''),
    _shift, p_preferred_visit_date,
    nullif(trim(COALESCE(p_notes, '')), ''),
    'novo', nullif(trim(COALESCE(p_utm_source, '')), ''),
    CASE WHEN COALESCE(_w.auto_whatsapp_reply, true) THEN _msg ELSE NULL END
  )
  RETURNING id INTO _lead_id;

  IF _source = 'website_visit_schedule' THEN
    _kind := 'visit';
    _title := 'Novo pedido de visita';
    _link := '/leads';
  ELSE
    _kind := 'info';
    _title := 'Novo pedido de informações';
    _link := '/leads';
  END IF;

  _desc := _name || ' · ' || _phone
    || COALESCE(' · ' || nullif(trim(COALESCE(p_student_name, '')), ''), '')
    || COALESCE(' · ' || nullif(trim(COALESCE(p_desired_grade, '')), ''), '');

  PERFORM public.notify_school_website_cta(_w.school_id, _kind, _title, _desc, _link);

  RETURN _lead_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_school_lead(
  text, text, text, text, text, text, text, text, timestamptz, text, text
) TO anon, authenticated;

-- ─── Assinatura da pré-inscrição: notificar escola ───────────────────────────

CREATE OR REPLACE FUNCTION public.sign_application_contract(
  p_token uuid,
  p_signer_name text,
  p_signature_data text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _app public.applications%ROWTYPE;
  _was_unsigned boolean;
BEGIN
  SELECT * INTO _app FROM public.applications WHERE public_token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidatura não encontrada';
  END IF;
  IF p_signer_name IS NULL OR length(trim(p_signer_name)) < 2 THEN
    RAISE EXCEPTION 'Nome do signatário obrigatório';
  END IF;
  IF p_signature_data IS NULL OR length(p_signature_data) < 20 THEN
    RAISE EXCEPTION 'Assinatura inválida';
  END IF;

  _was_unsigned := _app.contract_signed_at IS NULL;

  UPDATE public.applications
  SET
    contract_signed_at = now(),
    contract_signer_name = trim(p_signer_name),
    contract_signature_data = p_signature_data,
    status = CASE
      WHEN status IN ('draft', 'submitted') THEN 'submitted'
      ELSE status
    END,
    updated_at = now()
  WHERE id = _app.id;

  IF _was_unsigned THEN
    PERFORM public.notify_school_website_cta(
      _app.school_id,
      'pre_enrollment',
      'Nova pré-inscrição',
      trim(_app.parent_name) || ' · ' || trim(_app.parent_phone)
        || ' · aluno: ' || trim(_app.student_name)
        || COALESCE(' · ' || nullif(trim(COALESCE(_app.desired_grade, '')), ''), ''),
      '/matriculas?tab=candidaturas'
    );
  END IF;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sign_application_contract(uuid, text, text)
  TO anon, authenticated;

-- ─── Aceitar / rejeitar pré-inscrição (+ matrícula PENDING) ──────────────────

CREATE OR REPLACE FUNCTION public.review_school_application(
  p_application_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _app public.applications%ROWTYPE;
  _me uuid := auth.uid();
  _role public.user_role;
  _school uuid;
  _status text := lower(trim(COALESCE(p_status, '')));
  _student_id uuid;
  _enrollment_id uuid;
  _created_enrollment boolean := false;
BEGIN
  IF _me IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF _status NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'Estado inválido';
  END IF;

  SELECT * INTO _app FROM public.applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidatura não encontrada';
  END IF;

  SELECT p.school_id, p.role INTO _school, _role
  FROM public.profiles p
  WHERE p.id = _me AND COALESCE(p.is_active, true) = true;

  IF _school IS NULL OR _school <> _app.school_id THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;

  IF _role IS NULL OR _role NOT IN (
    'ADMIN'::public.user_role,
    'DIRECTOR'::public.user_role,
    'SECRETARY'::public.user_role,
    'RECEPTIONIST'::public.user_role,
    'SUPER_ADMIN'::public.user_role
  ) THEN
    RAISE EXCEPTION 'Sem permissão para rever pré-inscrições';
  END IF;

  IF _status = 'rejected' THEN
    -- Cancelar matrícula PENDING criada a partir desta candidatura (se existir).
    IF _app.student_id IS NOT NULL AND _app.academic_year_id IS NOT NULL THEN
      UPDATE public.enrollments e
      SET status = 'CANCELLED'
      WHERE e.student_id = _app.student_id
        AND e.academic_year_id = _app.academic_year_id
        AND e.status = 'PENDING';
    END IF;

    UPDATE public.applications
    SET status = 'rejected', updated_at = now()
    WHERE id = _app.id;

    IF _app.lead_id IS NOT NULL THEN
      UPDATE public.school_leads
      SET status = 'perdido', updated_at = now()
      WHERE id = _app.lead_id AND status IS DISTINCT FROM 'matriculado';
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'status', 'rejected',
      'student_id', _app.student_id,
      'enrollment_id', null,
      'enrollment_created', false
    );
  END IF;

  -- accepted
  _student_id := _app.student_id;

  IF _student_id IS NULL THEN
    INSERT INTO public.students (
      school_id, full_name, birth_date, gender, phone, classroom_id
    ) VALUES (
      _app.school_id,
      trim(_app.student_name),
      _app.student_birth_date,
      NULLIF(trim(COALESCE(_app.student_gender, '')), ''),
      NULLIF(trim(COALESCE(_app.parent_phone, '')), ''),
      _app.desired_classroom_id
    )
    RETURNING id INTO _student_id;

    UPDATE public.applications
    SET student_id = _student_id, updated_at = now()
    WHERE id = _app.id;
  ELSE
    -- Garantir turma pretendida no aluno se ainda vazia
    UPDATE public.students s
    SET
      classroom_id = COALESCE(s.classroom_id, _app.desired_classroom_id),
      updated_at = now()
    WHERE s.id = _student_id;
  END IF;

  _enrollment_id := NULL;
  IF _app.academic_year_id IS NOT NULL THEN
    SELECT e.id INTO _enrollment_id
    FROM public.enrollments e
    WHERE e.student_id = _student_id
      AND e.academic_year_id = _app.academic_year_id
      AND e.status IS DISTINCT FROM 'CANCELLED'
    ORDER BY CASE WHEN e.status = 'PENDING' THEN 0 WHEN e.status = 'ACTIVE' THEN 1 ELSE 2 END
    LIMIT 1;

    IF _enrollment_id IS NULL THEN
      INSERT INTO public.enrollments (
        student_id, classroom_id, academic_year_id, status, enrolled_at
      ) VALUES (
        _student_id,
        _app.desired_classroom_id,
        _app.academic_year_id,
        'PENDING',
        CURRENT_DATE
      )
      RETURNING id INTO _enrollment_id;
      _created_enrollment := true;
    END IF;
  END IF;

  UPDATE public.applications
  SET status = 'accepted', updated_at = now()
  WHERE id = _app.id;

  IF _app.lead_id IS NOT NULL THEN
    UPDATE public.school_leads
    SET status = 'matriculado', updated_at = now()
    WHERE id = _app.lead_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'accepted',
    'student_id', _student_id,
    'enrollment_id', _enrollment_id,
    'enrollment_created', _created_enrollment
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_school_application(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_school_application(uuid, text) TO authenticated;

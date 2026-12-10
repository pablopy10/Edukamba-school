-- Recuperação manual de cobranças em falta (auditoria + matrícula/evento pontual).

CREATE TABLE IF NOT EXISTS public.charge_recovery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  origin text NOT NULL,
  student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE SET NULL,
  rule_id uuid,
  period_index integer,
  entity_id uuid,
  fee_table text,
  fee_id uuid,
  created_count integer NOT NULL DEFAULT 0,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT charge_recovery_logs_origin_check CHECK (
    origin IN (
      'propinas',
      'matriculas',
      'extracurriculares',
      'transporte',
      'refeicoes',
      'eventos'
    )
  ),
  CONSTRAINT charge_recovery_logs_reason_len CHECK (char_length(trim(reason)) >= 5)
);

CREATE INDEX IF NOT EXISTS idx_charge_recovery_logs_school_created
  ON public.charge_recovery_logs (school_id, created_at DESC);

ALTER TABLE public.charge_recovery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS charge_recovery_logs_select ON public.charge_recovery_logs;
CREATE POLICY charge_recovery_logs_select ON public.charge_recovery_logs
  FOR SELECT TO authenticated
  USING (
    school_id = public.get_my_school()
    AND public.auth_can_manage_school_payments()
  );

DROP POLICY IF EXISTS charge_recovery_logs_insert ON public.charge_recovery_logs;
CREATE POLICY charge_recovery_logs_insert ON public.charge_recovery_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    school_id = public.get_my_school()
    AND public.auth_can_manage_school_payments()
  );

COMMENT ON TABLE public.charge_recovery_logs IS
  'Auditoria de cobranças recuperadas manualmente (motivo obrigatório).';

CREATE OR REPLACE FUNCTION public.log_charge_recovery(
  _school_id uuid,
  _origin text,
  _student_id uuid,
  _academic_year_id uuid,
  _rule_id uuid,
  _period_index integer,
  _entity_id uuid,
  _fee_table text,
  _fee_id uuid,
  _created_count integer,
  _reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _id uuid;
BEGIN
  IF _school_id IS NULL OR public.get_my_school() IS DISTINCT FROM _school_id THEN
    IF public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'Sem acesso a esta escola';
    END IF;
  END IF;

  IF NOT public.auth_can_manage_school_payments()
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão para recuperar cobranças';
  END IF;

  IF _reason IS NULL OR char_length(trim(_reason)) < 5 THEN
    RAISE EXCEPTION 'Motivo obrigatório (mín. 5 caracteres)';
  END IF;

  INSERT INTO public.charge_recovery_logs (
    school_id, actor_id, origin, student_id, academic_year_id,
    rule_id, period_index, entity_id, fee_table, fee_id, created_count, reason
  ) VALUES (
    _school_id, auth.uid(), _origin, _student_id, _academic_year_id,
    _rule_id, _period_index, _entity_id, _fee_table, _fee_id,
    COALESCE(_created_count, 0), trim(_reason)
  )
  RETURNING id INTO _id;

  RETURN _id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.log_charge_recovery(
  uuid, text, uuid, uuid, uuid, integer, uuid, text, uuid, integer, text
) TO authenticated;

-- Matrícula: cria cobrança em falta para inscrição ACTIVE do aluno/ano.
CREATE OR REPLACE FUNCTION public.recover_enrollment_fee(
  _student_id uuid,
  _academic_year_id uuid,
  _reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _enroll record;
  _rule record;
  _settings jsonb;
  _fee_type text;
  _amount numeric;
  _due_days integer;
  _prior_count integer;
  _fee_id uuid;
  _new_fee numeric;
  _renewal_fee numeric;
BEGIN
  IF _reason IS NULL OR char_length(trim(_reason)) < 5 THEN
    RAISE EXCEPTION 'Motivo obrigatório (mín. 5 caracteres)';
  END IF;

  SELECT s.id, s.school_id, s.classroom_id
  INTO _student
  FROM public.students s
  WHERE s.id = _student_id;

  IF _student.id IS NULL OR _student.school_id IS NULL THEN
    RAISE EXCEPTION 'Aluno não encontrado';
  END IF;

  IF public.get_my_school() IS DISTINCT FROM _student.school_id
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  IF NOT public.auth_can_manage_school_payments()
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão para recuperar cobranças';
  END IF;

  SELECT e.*
  INTO _enroll
  FROM public.enrollments e
  WHERE e.student_id = _student_id
    AND e.academic_year_id IS NOT DISTINCT FROM _academic_year_id
    AND e.status = 'ACTIVE'
  ORDER BY e.created_at DESC NULLS LAST
  LIMIT 1;

  IF _enroll.id IS NULL THEN
    RAISE EXCEPTION 'Sem matrícula ACTIVE para este aluno neste ano letivo';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.enrollment_fees ef
    WHERE ef.enrollment_id = _enroll.id
  ) THEN
    RAISE EXCEPTION 'Já existe cobrança de matrícula para esta inscrição';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.enrollment_fees ef
    WHERE ef.student_id = _student_id
      AND ef.school_id = _student.school_id
      AND ef.academic_year_id IS NOT DISTINCT FROM _academic_year_id
  ) THEN
    RAISE EXCEPTION 'Já existe cobrança de matrícula para este aluno neste ano';
  END IF;

  SELECT COUNT(*) INTO _prior_count
  FROM public.enrollments e
  WHERE e.student_id = _student_id
    AND e.id <> _enroll.id
    AND COALESCE(e.academic_year_id::text, '') <> COALESCE(_enroll.academic_year_id::text, '');

  IF _prior_count > 0 THEN
    _fee_type := 'RENEWAL';
  ELSE
    _fee_type := 'NEW';
  END IF;

  SELECT r.*
  INTO _rule
  FROM public.enrollment_charge_rules r
  WHERE r.school_id = _student.school_id
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND (
      r.target_scope = 'all_enrolled'
      OR (
        r.target_scope = 'classrooms'
        AND _student.classroom_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.enrollment_charge_rule_classrooms c
          WHERE c.charge_rule_id = r.id AND c.classroom_id = _student.classroom_id
        )
      )
      OR (
        r.target_scope = 'students'
        AND EXISTS (
          SELECT 1 FROM public.enrollment_charge_rule_students s
          WHERE s.charge_rule_id = r.id AND s.student_id = _student_id
        )
      )
    )
  ORDER BY
    CASE r.target_scope
      WHEN 'students' THEN 3
      WHEN 'classrooms' THEN 2
      ELSE 1
    END DESC,
    r.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    _due_days := COALESCE(_rule.due_offset_days, 15);
    IF _fee_type = 'RENEWAL' THEN
      _amount := COALESCE(_rule.amount_renewal, 0);
    ELSE
      _amount := COALESCE(_rule.amount_new, 0);
    END IF;
  ELSE
    _due_days := 15;
    SELECT settings INTO _settings FROM public.schools WHERE id = _student.school_id;
    _new_fee := COALESCE((_settings->>'enrollment_fee_new')::numeric, 0);
    _renewal_fee := COALESCE((_settings->>'enrollment_fee_renewal')::numeric, 0);
    IF _fee_type = 'RENEWAL' THEN
      _amount := _renewal_fee;
    ELSE
      _amount := _new_fee;
    END IF;
  END IF;

  IF _amount IS NULL OR _amount <= 0 THEN
    RAISE EXCEPTION 'Sem valor de matrícula configurado (regra ou definições da escola)';
  END IF;

  INSERT INTO public.enrollment_fees (
    school_id, student_id, enrollment_id, academic_year_id,
    fee_type, amount_due, due_date, is_paid, notes
  ) VALUES (
    _student.school_id,
    _student_id,
    _enroll.id,
    _academic_year_id,
    _fee_type,
    _amount,
    CURRENT_DATE + _due_days,
    false,
    'Recuperação manual: ' || trim(_reason)
  )
  RETURNING id INTO _fee_id;

  PERFORM public.log_charge_recovery(
    _student.school_id,
    'matriculas',
    _student_id,
    _academic_year_id,
    _rule.id,
    NULL,
    _enroll.id,
    'enrollment_fees',
    _fee_id,
    1,
    _reason
  );

  RETURN _fee_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.recover_enrollment_fee(uuid, uuid, text) TO authenticated;

-- Evento: gera cobrança em falta para um aluno sem apagar outras.
CREATE OR REPLACE FUNCTION public.recover_event_fee_for_student(
  _event_id uuid,
  _student_id uuid,
  _reason text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _evt record;
  _rule record;
  _due_date date;
  _billing_year uuid;
  _year record;
  _step integer := 1;
  _i integer;
  _im integer;
  _month_idx integer;
  _year_part integer;
  _insert_this boolean;
  _today date := (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date;
  _ins integer := 0;
  _audience_ok boolean := false;
BEGIN
  IF _reason IS NULL OR char_length(trim(_reason)) < 5 THEN
    RAISE EXCEPTION 'Motivo obrigatório (mín. 5 caracteres)';
  END IF;

  SELECT * INTO _evt FROM public.events WHERE id = _event_id;
  IF NOT FOUND OR _evt.school_id IS NULL THEN
    RAISE EXCEPTION 'Evento não encontrado';
  END IF;

  IF public.get_my_school() IS DISTINCT FROM _evt.school_id
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  IF NOT public.auth_can_manage_school_payments()
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão para recuperar cobranças';
  END IF;

  IF upper(trim(coalesce(_evt.audience, ''))) = 'STAFF' THEN
    RAISE EXCEPTION 'Eventos de staff não geram cobranças a alunos';
  END IF;

  SELECT r.* INTO _rule FROM public.event_charge_rules r WHERE r.event_id = _event_id LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evento sem regra de cobrança';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.event_audience_student_ids(_evt.school_id, _evt.audience) aud
    WHERE aud.student_id = _student_id
  ) INTO _audience_ok;

  IF NOT _audience_ok THEN
    RAISE EXCEPTION 'Aluno fora da audiência do evento';
  END IF;

  IF _rule.target_scope = 'students' AND NOT EXISTS (
    SELECT 1 FROM public.event_charge_rule_students rs
    WHERE rs.charge_rule_id = _rule.id AND rs.student_id = _student_id
  ) THEN
    RAISE EXCEPTION 'Aluno fora do âmbito da regra do evento';
  END IF;

  IF _rule.target_scope = 'classrooms' AND NOT EXISTS (
    SELECT 1
    FROM public.students s
    INNER JOIN public.event_charge_rule_classrooms rc
      ON rc.classroom_id = s.classroom_id AND rc.charge_rule_id = _rule.id
    WHERE s.id = _student_id
  ) THEN
    RAISE EXCEPTION 'Aluno fora das turmas da regra do evento';
  END IF;

  _billing_year := COALESCE(
    _rule.academic_year_id,
    (SELECT id FROM public.academic_years WHERE school_id = _evt.school_id AND is_active LIMIT 1)
  );

  SELECT * INTO _year FROM public.academic_years WHERE id = _billing_year;

  IF COALESCE(_rule.months_count, 1) > 1 THEN
    IF _year IS NULL THEN
      RAISE EXCEPTION 'Ano letivo da regra de evento em falta';
    END IF;

    _step := CASE COALESCE(_rule.recurrence, 'monthly')
      WHEN 'quarterly' THEN 3
      WHEN 'semester' THEN 6
      WHEN 'yearly' THEN 12
      ELSE 1
    END;

    FOR _i IN 0..GREATEST(0, COALESCE(_rule.months_count, 1) - 1) LOOP
      _im := _i * _step;
      _month_idx := ((_rule.start_month - 1 + _im) % 12) + 1;
      _year_part := EXTRACT(YEAR FROM _year.start_date)::int + ((_rule.start_month - 1 + _im) / 12);
      _due_date := make_date(_year_part, _month_idx, LEAST(COALESCE(_rule.due_day, 10), 28));
      _due_date := public.charge_rule_adjust_due_to_academic_year(
        _due_date, _year.start_date, _year.end_date
      );
      IF _due_date IS NULL THEN
        CONTINUE;
      END IF;

      IF COALESCE(_rule.generate_all_upfront, false) THEN
        _insert_this := true;
      ELSE
        _insert_this := (_due_date <= _today)
          OR (
            EXTRACT(YEAR FROM _due_date) = EXTRACT(YEAR FROM _today)
            AND EXTRACT(MONTH FROM _due_date) = EXTRACT(MONTH FROM _today)
          );
      END IF;

      IF NOT _insert_this THEN
        CONTINUE;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.event_fees ef
        WHERE ef.event_id = _event_id
          AND ef.student_id = _student_id
          AND ef.due_date = _due_date
      ) THEN
        CONTINUE;
      END IF;

      INSERT INTO public.event_fees (
        school_id, event_id, student_id, academic_year_id,
        amount_due, due_date, month_index, is_paid
      ) VALUES (
        _evt.school_id, _event_id, _student_id, _billing_year,
        _rule.monthly_amount::numeric, _due_date, _month_idx, false
      );
      _ins := _ins + 1;
    END LOOP;
  ELSE
    IF _evt.event_date IS NULL THEN
      RAISE EXCEPTION 'Evento sem data';
    END IF;

    _due_date := make_date(
      EXTRACT(YEAR FROM _evt.event_date)::INT,
      EXTRACT(MONTH FROM _evt.event_date)::INT,
      LEAST(GREATEST(COALESCE(_rule.due_day, 10), 1), 28)
    );
    IF _due_date > _evt.event_date::date THEN
      _due_date := _evt.event_date::date;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.event_fees ef
      WHERE ef.event_id = _event_id
        AND ef.student_id = _student_id
        AND ef.due_date = _due_date
    ) THEN
      INSERT INTO public.event_fees (
        school_id, event_id, student_id, academic_year_id,
        amount_due, due_date, month_index, is_paid
      ) VALUES (
        _evt.school_id, _event_id, _student_id, _billing_year,
        _rule.monthly_amount::numeric, _due_date,
        EXTRACT(MONTH FROM _evt.event_date)::int, false
      );
      _ins := 1;
    END IF;
  END IF;

  IF _ins <= 0 THEN
    RAISE EXCEPTION 'Nenhuma cobrança criada (já existe ou período ainda não devido)';
  END IF;

  PERFORM public.log_charge_recovery(
    _evt.school_id,
    'eventos',
    _student_id,
    _billing_year,
    _rule.id,
    NULL,
    _event_id,
    'event_fees',
    NULL,
    _ins,
    _reason
  );

  RETURN _ins;
END;
$$;

GRANT EXECUTE ON FUNCTION public.recover_event_fee_for_student(uuid, uuid, text) TO authenticated;

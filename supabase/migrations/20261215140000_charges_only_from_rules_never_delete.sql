-- Cobranças só a partir de regras de cobrança (sem fallbacks de inscrição/entidade).
-- Remover uma regra NUNCA apaga cobranças já geradas.

-- ---- generate_transport_fees: só regra; nunca apaga; sem fallback rota/override ----
CREATE OR REPLACE FUNCTION public.generate_transport_fees(_enrollment_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _enroll record;
  _route record;
  _student record;
  _rule record;
  _year record;
  _billing_year uuid;
  _winning_rule_id uuid;
  _amount numeric;
  _pct numeric;
  _i integer;
  _due_date date;
  _month_idx integer;
  _created integer := 0;
BEGIN
  SELECT * INTO _enroll FROM public.transport_enrollments WHERE id = _enrollment_id;
  IF _enroll IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _route FROM public.transport_routes WHERE id = _enroll.route_id;
  IF _route IS NULL THEN RETURN 0; END IF;

  SELECT s.id, s.classroom_id, s.school_id INTO _student FROM public.students s WHERE s.id = _enroll.student_id;
  IF _student IS NULL THEN RETURN 0; END IF;

  _billing_year := (SELECT id FROM public.academic_years WHERE school_id = _enroll.school_id AND is_active LIMIT 1);
  IF _billing_year IS NULL THEN RETURN 0; END IF;

  _winning_rule_id := public.resolve_transport_charge_rule_id_for_student(
    _enroll.student_id, _enroll.route_id, _billing_year
  );
  IF _winning_rule_id IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _rule FROM public.transport_charge_rules WHERE id = _winning_rule_id;
  IF _rule IS NULL OR COALESCE(_rule.monthly_amount, 0) <= 0 THEN RETURN 0; END IF;

  SELECT * INTO _year FROM public.academic_years WHERE id = COALESCE(_rule.academic_year_id, _billing_year);
  IF _year IS NULL THEN RETURN 0; END IF;

  _pct := public.family_discount_percentage_for_student(_enroll.school_id, _enroll.student_id, 'transport');
  _amount := GREATEST(0, COALESCE(_rule.monthly_amount, 0) * (1 - _pct / 100));

  FOR _i IN 0..GREATEST(0, COALESCE(_rule.months_count, 1) - 1) LOOP
    _due_date := public.charge_rule_period_due_date(
      _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
      _i, _rule.recurrence, _rule.due_day
    );
    IF _due_date IS NULL THEN CONTINUE; END IF;
    IF NOT public.charge_rule_period_is_due_now(_due_date, _rule.generate_all_upfront) THEN CONTINUE; END IF;

    _month_idx := EXTRACT(MONTH FROM _due_date)::int;

    IF EXISTS (
      SELECT 1 FROM public.transport_fees tf
      WHERE tf.enrollment_id = _enroll.id
        AND tf.academic_year_id = COALESCE(_rule.academic_year_id, _billing_year)
        AND tf.due_date = _due_date
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.transport_fees (
      school_id, enrollment_id, student_id, route_id, academic_year_id,
      amount_due, due_date, month_index, is_paid
    ) VALUES (
      _enroll.school_id, _enroll.id, _enroll.student_id, _enroll.route_id,
      COALESCE(_rule.academic_year_id, _billing_year),
      _amount, _due_date, _month_idx, false
    );
    _created := _created + 1;
  END LOOP;

  RETURN _created;
END;
$$;

-- ---- generate_activity_fees: só regra; nunca apaga; sem fallback enrollment_fee ----
CREATE OR REPLACE FUNCTION public.generate_activity_fees(_enrollment_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _enroll record;
  _activity record;
  _rule record;
  _year record;
  _billing_year uuid;
  _winning_rule_id uuid;
  _amount numeric;
  _i integer;
  _due_date date;
  _month_idx integer;
  _created integer := 0;
BEGIN
  SELECT * INTO _enroll FROM public.extracurricular_enrollments WHERE id = _enrollment_id;
  IF _enroll IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _activity FROM public.extracurricular_activities WHERE id = _enroll.activity_id;
  IF _activity IS NULL THEN RETURN 0; END IF;

  _billing_year := COALESCE(
    _activity.academic_year_id,
    (SELECT id FROM public.academic_years WHERE school_id = _enroll.school_id AND is_active LIMIT 1)
  );
  IF _billing_year IS NULL THEN RETURN 0; END IF;

  _winning_rule_id := public.resolve_activity_charge_rule_id_for_student(
    _enroll.student_id, _activity.id, _billing_year
  );
  IF _winning_rule_id IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _rule FROM public.activity_charge_rules WHERE id = _winning_rule_id;
  IF _rule IS NULL OR COALESCE(_rule.monthly_amount, 0) <= 0 THEN RETURN 0; END IF;

  SELECT * INTO _year FROM public.academic_years WHERE id = COALESCE(_rule.academic_year_id, _billing_year);
  IF _year IS NULL THEN RETURN 0; END IF;

  _amount := COALESCE(_rule.monthly_amount, 0);

  FOR _i IN 0..GREATEST(0, COALESCE(_rule.months_count, 1) - 1) LOOP
    _due_date := public.charge_rule_period_due_date(
      _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
      _i, _rule.recurrence, _rule.due_day
    );
    IF _due_date IS NULL THEN CONTINUE; END IF;
    IF NOT public.charge_rule_period_is_due_now(_due_date, _rule.generate_all_upfront) THEN CONTINUE; END IF;

    _month_idx := EXTRACT(MONTH FROM _due_date)::int;

    IF EXISTS (
      SELECT 1 FROM public.activity_fees af
      WHERE af.enrollment_id = _enroll.id
        AND af.academic_year_id = COALESCE(_rule.academic_year_id, _billing_year)
        AND af.due_date = _due_date
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.activity_fees (
      enrollment_id, activity_id, student_id, school_id, academic_year_id,
      amount_due, due_date, month_index, is_paid
    ) VALUES (
      _enrollment_id, _activity.id, _enroll.student_id, _enroll.school_id,
      COALESCE(_rule.academic_year_id, _billing_year),
      _amount, _due_date, _month_idx, false
    );
    _created := _created + 1;
  END LOOP;

  RETURN _created;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.generate_activity_fees(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.generate_activity_fees(uuid) TO authenticated;

-- ---- generate_meal_fees: só regra; nunca apaga; sem fallback mensalidade ----
CREATE OR REPLACE FUNCTION public.generate_meal_fees(_enrollment_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _enroll record;
  _program record;
  _rule record;
  _year record;
  _billing_year uuid;
  _winning_rule_id uuid;
  _amount numeric;
  _pct numeric;
  _i integer;
  _due_date date;
  _month_idx integer;
  _created integer := 0;
BEGIN
  SELECT * INTO _enroll FROM public.meal_enrollments WHERE id = _enrollment_id;
  IF _enroll IS NULL THEN RETURN 0; END IF;
  IF COALESCE(_enroll.status, '') <> 'ACTIVE' THEN RETURN 0; END IF;

  SELECT * INTO _program FROM public.meal_programs WHERE id = _enroll.meal_program_id;
  IF _program IS NULL THEN RETURN 0; END IF;

  _billing_year := COALESCE(
    _program.academic_year_id,
    (SELECT id FROM public.academic_years WHERE school_id = _enroll.school_id AND is_active LIMIT 1)
  );
  IF _billing_year IS NULL THEN RETURN 0; END IF;

  _winning_rule_id := public.resolve_meal_charge_rule_id_for_student(
    _enroll.student_id, _program.id, _billing_year
  );
  IF _winning_rule_id IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _rule FROM public.meal_charge_rules WHERE id = _winning_rule_id;
  IF _rule IS NULL OR COALESCE(_rule.monthly_amount, 0) <= 0 THEN RETURN 0; END IF;

  SELECT * INTO _year FROM public.academic_years WHERE id = COALESCE(_rule.academic_year_id, _billing_year);
  IF _year IS NULL THEN RETURN 0; END IF;

  _pct := public.family_discount_percentage_for_student(_enroll.school_id, _enroll.student_id, 'meal');
  _amount := GREATEST(0, COALESCE(_rule.monthly_amount, 0) * (1 - _pct / 100));

  FOR _i IN 0..GREATEST(0, COALESCE(_rule.months_count, 1) - 1) LOOP
    _due_date := public.charge_rule_period_due_date(
      _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
      _i, _rule.recurrence, _rule.due_day
    );
    IF _due_date IS NULL THEN CONTINUE; END IF;
    IF NOT public.charge_rule_period_is_due_now(_due_date, _rule.generate_all_upfront) THEN CONTINUE; END IF;

    _month_idx := EXTRACT(MONTH FROM _due_date)::int;

    IF EXISTS (
      SELECT 1 FROM public.meal_fees mf
      WHERE mf.enrollment_id = _enroll.id
        AND mf.academic_year_id = COALESCE(_rule.academic_year_id, _billing_year)
        AND mf.due_date = _due_date
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.meal_fees (
      school_id, enrollment_id, student_id, meal_program_id, academic_year_id,
      amount_due, due_date, month_index, is_paid
    ) VALUES (
      _enroll.school_id, _enroll.id, _enroll.student_id, _program.id,
      COALESCE(_rule.academic_year_id, _billing_year),
      _amount, _due_date, _month_idx, false
    );
    _created := _created + 1;
  END LOOP;

  RETURN _created;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.generate_meal_fees(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.generate_meal_fees(uuid) TO authenticated;

-- ---- generate_event_fees: só regra; nunca apaga cobranças existentes ----
CREATE OR REPLACE FUNCTION public.generate_event_fees(_event_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _evt RECORD;
  _rule RECORD;
  _due_date DATE;
  _last_day SMALLINT;
  _ins INTEGER := 0;
  _billing_year UUID;
BEGIN
  SELECT * INTO _evt FROM public.events WHERE id = _event_id;
  IF NOT FOUND OR _evt.school_id IS NULL THEN RETURN 0; END IF;

  -- Sem regra / audiência staff: não gerar e NÃO apagar cobranças existentes
  IF upper(trim(coalesce(_evt.audience, ''))) = 'STAFF' THEN
    RETURN 0;
  END IF;

  SELECT r.* INTO _rule FROM public.event_charge_rules r WHERE r.event_id = _event_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  _billing_year := COALESCE(
    _rule.academic_year_id,
    (SELECT id FROM public.academic_years WHERE school_id = _evt.school_id AND is_active LIMIT 1)
  );

  _last_day := EXTRACT(DAY FROM (_evt.event_date::timestamp + INTERVAL '1 month - 1 day'))::SMALLINT;
  _due_date := make_date(
    EXTRACT(YEAR FROM _evt.event_date)::INT,
    EXTRACT(MONTH FROM _evt.event_date)::INT,
    LEAST(GREATEST(COALESCE(_rule.due_day, 10), 1), _last_day)
  );
  IF _due_date > _evt.event_date::date THEN _due_date := _evt.event_date::date; END IF;

  IF _rule.target_scope = 'students' THEN
    INSERT INTO public.event_fees (school_id, event_id, student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
    SELECT DISTINCT _evt.school_id, _evt.id, q.student_id, _billing_year,
      GREATEST(0, _rule.monthly_amount::numeric * (1 - public.family_discount_percentage_for_student(_evt.school_id, q.student_id, 'event') / 100)),
      _due_date, EXTRACT(MONTH FROM _evt.event_date)::INT, false
    FROM (
      SELECT s.id AS student_id
      FROM public.students s
      INNER JOIN public.event_audience_student_ids(_evt.school_id, _evt.audience) aud ON aud.student_id = s.id
      INNER JOIN public.event_charge_rule_students rs ON rs.student_id = s.id AND rs.charge_rule_id = _rule.id
      WHERE NOT EXISTS (
        SELECT 1 FROM public.event_charge_rule_except_students x
        WHERE x.charge_rule_id = _rule.id AND x.student_id = s.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.event_fees ef
        WHERE ef.event_id = _evt.id AND ef.student_id = s.id
      )
    ) q;
    GET DIAGNOSTICS _ins = ROW_COUNT;
    RETURN _ins;
  END IF;

  IF _rule.target_scope = 'classrooms' THEN
    INSERT INTO public.event_fees (school_id, event_id, student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
    SELECT DISTINCT _evt.school_id, _evt.id, q.student_id, _billing_year,
      GREATEST(0, _rule.monthly_amount::numeric * (1 - public.family_discount_percentage_for_student(_evt.school_id, q.student_id, 'event') / 100)),
      _due_date, EXTRACT(MONTH FROM _evt.event_date)::INT, false
    FROM (
      SELECT s.id AS student_id
      FROM public.students s
      INNER JOIN public.event_audience_student_ids(_evt.school_id, _evt.audience) aud ON aud.student_id = s.id
      INNER JOIN public.event_charge_rule_classrooms rc ON rc.classroom_id = s.classroom_id AND rc.charge_rule_id = _rule.id
      WHERE NOT EXISTS (
        SELECT 1 FROM public.event_charge_rule_except_students x
        WHERE x.charge_rule_id = _rule.id AND x.student_id = s.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.event_fees ef
        WHERE ef.event_id = _evt.id AND ef.student_id = s.id
      )
    ) q;
    GET DIAGNOSTICS _ins = ROW_COUNT;
    RETURN _ins;
  END IF;

  INSERT INTO public.event_fees (school_id, event_id, student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
  SELECT DISTINCT _evt.school_id, _evt.id, q.student_id, _billing_year,
    GREATEST(0, _rule.monthly_amount::numeric * (1 - public.family_discount_percentage_for_student(_evt.school_id, q.student_id, 'event') / 100)),
    _due_date, EXTRACT(MONTH FROM _evt.event_date)::INT, false
  FROM (
    SELECT s.id AS student_id
    FROM public.students s
    INNER JOIN public.event_audience_student_ids(_evt.school_id, _evt.audience) aud ON aud.student_id = s.id
    WHERE NOT EXISTS (
      SELECT 1 FROM public.event_charge_rule_except_students x
      WHERE x.charge_rule_id = _rule.id AND x.student_id = s.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.event_fees ef
      WHERE ef.event_id = _evt.id AND ef.student_id = s.id
    )
  ) q;
  GET DIAGNOSTICS _ins = ROW_COUNT;
  RETURN _ins;
END;
$$;

-- Ao apagar regra de evento: não regenerar (evita qualquer efeito colateral)
CREATE OR REPLACE FUNCTION public.tg_refresh_event_fees_after_charge_rule_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  PERFORM public.generate_event_fees(NEW.event_id);
  RETURN NEW;
END;
$$;

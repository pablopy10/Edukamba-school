-- Desconto familiar: TODOS os irmãos (quando a família tem N+ filhos) recebem o %.
-- A escola escolhe módulos: propina, matrícula, evento, transporte, refeição.

ALTER TABLE public.family_discount_rules
  ADD COLUMN IF NOT EXISTS apply_to_tuition boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS apply_to_enrollment boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS apply_to_event boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS apply_to_transport boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS apply_to_meal boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.family_discount_rules.sibling_position IS
  'Mínimo de filhos na família para a regra aplicar. Com N+ filhos, TODOS recebem o desconto.';

-- Percentagem familiar para um aluno/módulo (0 se não aplicável).
CREATE OR REPLACE FUNCTION public.family_discount_percentage_for_student(
  _school_id uuid,
  _student_id uuid,
  _module text
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _parent_id uuid;
  _sibling_count integer;
  _pct numeric := 0;
BEGIN
  IF _school_id IS NULL OR _student_id IS NULL OR _module IS NULL THEN
    RETURN 0;
  END IF;

  SELECT parent_id INTO _parent_id
  FROM public.students
  WHERE id = _student_id AND school_id = _school_id;

  IF _parent_id IS NULL THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*)::integer INTO _sibling_count
  FROM public.students
  WHERE parent_id = _parent_id AND school_id = _school_id;

  IF _sibling_count < 2 THEN
    RETURN 0;
  END IF;

  SELECT r.discount_percentage INTO _pct
  FROM public.family_discount_rules r
  WHERE r.school_id = _school_id
    AND r.sibling_position <= _sibling_count
    AND (
      (_module = 'tuition' AND r.apply_to_tuition)
      OR (_module = 'enrollment' AND r.apply_to_enrollment)
      OR (_module = 'event' AND r.apply_to_event)
      OR (_module = 'transport' AND r.apply_to_transport)
      OR (_module = 'meal' AND r.apply_to_meal)
    )
  ORDER BY r.sibling_position DESC
  LIMIT 1;

  RETURN COALESCE(_pct, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.family_discount_percentage_for_student(uuid, uuid, text) TO authenticated;

-- ---- Propinas: generate_student_fee_for_rule_period ---------------------------
CREATE OR REPLACE FUNCTION public.generate_student_fee_for_rule_period(
  _student_id uuid,
  _academic_year_id uuid,
  _fee_rule_id uuid,
  _period_index integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _rule record;
  _year record;
  _winning_rule_id uuid;
  _discount_percentage numeric := 0;
  _discount_fixed numeric := 0;
  _final_amount numeric;
  _override record;
  _due_date date;
  _month_idx integer;
  _has_existing boolean;
BEGIN
  IF _period_index IS NULL OR _period_index < 0 THEN RETURN 0; END IF;

  SELECT s.id, s.school_id, s.parent_id, c.grade_level, s.classroom_id
  INTO _student
  FROM public.students s
  LEFT JOIN public.classrooms c ON c.id = s.classroom_id
  WHERE s.id = _student_id;
  IF _student IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _rule FROM public.fee_rules WHERE id = _fee_rule_id AND school_id = _student.school_id;
  IF _rule IS NULL THEN RETURN 0; END IF;
  IF _rule.academic_year_id IS NOT NULL AND _rule.academic_year_id IS DISTINCT FROM _academic_year_id THEN RETURN 0; END IF;

  _winning_rule_id := public.resolve_fee_rule_id_for_student(_student_id, _academic_year_id);
  IF _winning_rule_id IS DISTINCT FROM _fee_rule_id THEN RETURN 0; END IF;
  IF _period_index > _rule.months_count - 1 THEN RETURN 0; END IF;

  SELECT * INTO _year FROM public.academic_years WHERE id = _academic_year_id;
  IF _year IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _override
  FROM public.student_discounts
  WHERE student_id = _student_id
    AND (academic_year_id = _academic_year_id OR academic_year_id IS NULL)
    AND is_active = true
  ORDER BY academic_year_id NULLS LAST
  LIMIT 1;

  IF _override IS NOT NULL THEN
    _discount_percentage := COALESCE(_override.discount_percentage, 0);
    _discount_fixed := COALESCE(_override.discount_fixed_amount, 0);
  ELSE
    _discount_percentage := public.family_discount_percentage_for_student(
      _student.school_id, _student_id, 'tuition'
    );
  END IF;

  _final_amount := _rule.monthly_amount * (1 - _discount_percentage / 100) - _discount_fixed;
  IF _final_amount < 0 THEN _final_amount := 0; END IF;

  _due_date := public.charge_rule_period_due_date(
    _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
    _period_index, _rule.recurrence, _rule.due_day
  );
  IF _due_date IS NULL THEN RETURN 0; END IF;
  _month_idx := EXTRACT(MONTH FROM _due_date)::int;

  SELECT EXISTS (
    SELECT 1 FROM public.student_fees sf
    WHERE sf.student_id = _student_id AND sf.academic_year_id = _academic_year_id AND sf.due_date = _due_date
  ) INTO _has_existing;
  IF _has_existing THEN RETURN 0; END IF;

  INSERT INTO public.student_fees (student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
  VALUES (_student_id, _academic_year_id, _final_amount, _due_date, _month_idx, false);
  RETURN 1;
END;
$$;

-- ---- Propinas: generate_student_fees_for_year (desconto familiar a todos) ----
CREATE OR REPLACE FUNCTION public.generate_student_fees_for_year(
  _student_id uuid,
  _academic_year_id uuid,
  _force_all boolean DEFAULT false
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _rule record;
  _year record;
  _discount_percentage numeric := 0;
  _discount_fixed numeric := 0;
  _final_amount numeric;
  _base_amount numeric;
  _override record;
  _due_date date;
  _month_idx integer;
  _created_count integer := 0;
  _has_existing boolean;
  _today date := (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date;
  _today_month date;
  _period_month date;
  _last_month date;
  _prior numeric;
  _due_day integer;
BEGIN
  _today_month := date_trunc('month', _today)::date;

  SELECT s.id, s.school_id, s.parent_id, c.grade_level, s.classroom_id
  INTO _student
  FROM public.students s
  LEFT JOIN public.classrooms c ON c.id = s.classroom_id
  WHERE s.id = _student_id;
  IF _student IS NULL THEN RETURN 0; END IF;

  SELECT * INTO _year FROM public.academic_years WHERE id = _academic_year_id;
  IF _year IS NULL THEN RETURN 0; END IF;

  _rule := NULL;
  SELECT fr.* INTO _rule
  FROM public.fee_rules fr
  INNER JOIN public.fee_rule_students fs ON fs.fee_rule_id = fr.id AND fs.student_id = _student_id
  WHERE fr.school_id = _student.school_id
    AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
  ORDER BY fr.academic_year_id NULLS LAST LIMIT 1;

  IF _rule IS NULL AND _student.classroom_id IS NOT NULL THEN
    SELECT fr.* INTO _rule
    FROM public.fee_rules fr
    INNER JOIN public.fee_rule_classrooms fc ON fc.fee_rule_id = fr.id AND fc.classroom_id = _student.classroom_id
    WHERE fr.school_id = _student.school_id
      AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
    ORDER BY fr.academic_year_id NULLS LAST LIMIT 1;
  END IF;

  IF _rule IS NULL AND _student.grade_level IS NOT NULL THEN
    SELECT fr.* INTO _rule
    FROM public.fee_rules fr
    WHERE fr.school_id = _student.school_id
      AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
      AND fr.target_scope = 'grade_level' AND fr.grade_level = _student.grade_level
    ORDER BY fr.academic_year_id NULLS LAST LIMIT 1;
  END IF;

  IF _rule IS NULL THEN
    SELECT fr.* INTO _rule
    FROM public.fee_rules fr
    WHERE fr.school_id = _student.school_id
      AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
    ORDER BY (fr.academic_year_id IS NOT NULL) DESC, fr.created_at DESC LIMIT 1;
  END IF;

  SELECT * INTO _override
  FROM public.student_discounts
  WHERE student_id = _student_id
    AND (academic_year_id = _academic_year_id OR academic_year_id IS NULL)
    AND is_active = true
  ORDER BY academic_year_id NULLS LAST LIMIT 1;

  IF _override IS NOT NULL THEN
    _discount_percentage := COALESCE(_override.discount_percentage, 0);
    _discount_fixed := COALESCE(_override.discount_fixed_amount, 0);
  ELSE
    _discount_percentage := public.family_discount_percentage_for_student(
      _student.school_id, _student_id, 'tuition'
    );
  END IF;

  SELECT sf.amount_due INTO _prior
  FROM public.student_fees sf
  WHERE sf.student_id = _student_id AND sf.academic_year_id = _academic_year_id
  ORDER BY sf.due_date DESC LIMIT 1;

  IF _prior IS NOT NULL THEN
    _base_amount := _prior;
  ELSIF _rule IS NOT NULL THEN
    _base_amount := _rule.monthly_amount;
  ELSE
    RETURN 0;
  END IF;

  IF _prior IS NULL THEN
    _final_amount := _base_amount * (1 - _discount_percentage / 100) - _discount_fixed;
  ELSE
    _final_amount := _prior;
  END IF;
  IF _final_amount < 0 THEN _final_amount := 0; END IF;

  _due_day := LEAST(GREATEST(COALESCE(_rule.due_day, 10), 1), 28);

  IF _rule.billing_start_date IS NOT NULL THEN
    _period_month := date_trunc('month', _rule.billing_start_date)::date;
  ELSIF _year.start_date IS NOT NULL THEN
    _period_month := date_trunc('month', _year.start_date)::date;
  ELSE
    _period_month := make_date(EXTRACT(YEAR FROM _today)::int, COALESCE(_rule.start_month, 9), 1);
  END IF;

  _last_month := _today_month;
  IF _force_all OR COALESCE(_rule.generate_all_upfront, false) THEN
    IF _rule.billing_end_date IS NOT NULL THEN
      _last_month := date_trunc('month', _rule.billing_end_date)::date;
    ELSIF _year.end_date IS NOT NULL THEN
      _last_month := date_trunc('month', _year.end_date)::date;
    END IF;
  ELSIF _rule.billing_end_date IS NOT NULL
        AND date_trunc('month', _rule.billing_end_date)::date < _last_month THEN
    _last_month := date_trunc('month', _rule.billing_end_date)::date;
  END IF;

  WHILE _period_month <= _last_month LOOP
    _month_idx := EXTRACT(MONTH FROM _period_month)::int;
    _due_date := make_date(EXTRACT(YEAR FROM _period_month)::int, _month_idx, _due_day);
    IF _year.end_date IS NOT NULL AND _due_date > _year.end_date THEN _due_date := _year.end_date; END IF;
    IF _year.start_date IS NOT NULL AND _due_date < _year.start_date THEN _due_date := _year.start_date; END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.student_fees sf
      WHERE sf.student_id = _student_id AND sf.academic_year_id = _academic_year_id AND sf.month_index = _month_idx
    ) INTO _has_existing;

    IF NOT _has_existing THEN
      INSERT INTO public.student_fees (student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
      VALUES (_student_id, _academic_year_id, _final_amount, _due_date, _month_idx, false);
      _created_count := _created_count + 1;
    END IF;

    _period_month := (_period_month + INTERVAL '1 month')::date;
  END LOOP;

  RETURN _created_count;
END;
$$;

-- Recalcular propinas em aberto
CREATE OR REPLACE FUNCTION public.recalculate_unpaid_tuition_sibling_discounts(_school_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _fee record;
  _student record;
  _rule_id uuid;
  _rule record;
  _discount_percentage numeric;
  _discount_fixed numeric;
  _final_amount numeric;
  _override record;
  _updated integer := 0;
BEGIN
  FOR _fee IN
    SELECT sf.id, sf.student_id, sf.academic_year_id, sf.amount_due
    FROM public.student_fees sf
    INNER JOIN public.students s ON s.id = sf.student_id
    WHERE COALESCE(sf.is_paid, false) = false
      AND (_school_id IS NULL OR s.school_id = _school_id)
  LOOP
    SELECT s.id, s.school_id, s.parent_id INTO _student FROM public.students s WHERE s.id = _fee.student_id;
    IF _student IS NULL THEN CONTINUE; END IF;

    _rule_id := public.resolve_fee_rule_id_for_student(_fee.student_id, _fee.academic_year_id);
    IF _rule_id IS NULL THEN CONTINUE; END IF;
    SELECT * INTO _rule FROM public.fee_rules WHERE id = _rule_id;
    IF _rule IS NULL THEN CONTINUE; END IF;

    _discount_percentage := 0;
    _discount_fixed := 0;

    SELECT * INTO _override
    FROM public.student_discounts
    WHERE student_id = _fee.student_id
      AND (academic_year_id = _fee.academic_year_id OR academic_year_id IS NULL)
      AND is_active = true
    ORDER BY academic_year_id NULLS LAST LIMIT 1;

    IF _override IS NOT NULL THEN
      _discount_percentage := COALESCE(_override.discount_percentage, 0);
      _discount_fixed := COALESCE(_override.discount_fixed_amount, 0);
    ELSE
      _discount_percentage := public.family_discount_percentage_for_student(
        _student.school_id, _fee.student_id, 'tuition'
      );
    END IF;

    _final_amount := _rule.monthly_amount * (1 - _discount_percentage / 100) - _discount_fixed;
    IF _final_amount < 0 THEN _final_amount := 0; END IF;

    IF _fee.amount_due IS DISTINCT FROM _final_amount THEN
      UPDATE public.student_fees SET amount_due = _final_amount WHERE id = _fee.id;
      _updated := _updated + 1;
    END IF;
  END LOOP;
  RETURN _updated;
END;
$$;

-- ---- Domínio: transport / activity / meal -----------------------------------
CREATE OR REPLACE FUNCTION public.generate_transport_fee_for_rule_period(
  _student_id uuid, _academic_year_id uuid, _charge_rule_id uuid, _period_index integer
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _student record; _rule record; _year record; _enroll record;
  _winning_rule_id uuid; _due_date date; _month_idx integer; _has_existing boolean;
  _amount numeric; _pct numeric;
BEGIN
  IF _period_index IS NULL OR _period_index < 0 THEN RETURN 0; END IF;
  SELECT s.id, s.school_id, s.classroom_id INTO _student FROM public.students s WHERE s.id = _student_id;
  IF _student IS NULL THEN RETURN 0; END IF;
  SELECT r.* INTO _rule FROM public.transport_charge_rules r WHERE r.id = _charge_rule_id AND r.school_id = _student.school_id;
  IF _rule IS NULL THEN RETURN 0; END IF;
  IF _rule.academic_year_id IS NOT NULL AND _rule.academic_year_id IS DISTINCT FROM _academic_year_id THEN RETURN 0; END IF;
  IF _period_index > COALESCE(_rule.months_count, 1) - 1 THEN RETURN 0; END IF;
  _winning_rule_id := public.resolve_transport_charge_rule_id_for_student(_student_id, _rule.route_id, _academic_year_id);
  IF _winning_rule_id IS DISTINCT FROM _charge_rule_id THEN RETURN 0; END IF;
  SELECT * INTO _enroll FROM public.transport_enrollments e
  WHERE e.student_id = _student_id AND e.route_id = _rule.route_id AND e.school_id = _student.school_id LIMIT 1;
  IF _enroll IS NULL THEN RETURN 0; END IF;
  SELECT * INTO _year FROM public.academic_years WHERE id = _academic_year_id;
  IF _year IS NULL THEN RETURN 0; END IF;
  _due_date := public.charge_rule_period_due_date(
    _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
    _period_index, _rule.recurrence, _rule.due_day
  );
  IF _due_date IS NULL THEN RETURN 0; END IF;
  _month_idx := EXTRACT(MONTH FROM _due_date)::int;
  SELECT EXISTS (
    SELECT 1 FROM public.transport_fees tf
    WHERE tf.enrollment_id = _enroll.id AND tf.academic_year_id = _academic_year_id AND tf.due_date = _due_date
  ) INTO _has_existing;
  IF _has_existing THEN RETURN 0; END IF;
  _pct := public.family_discount_percentage_for_student(_student.school_id, _student_id, 'transport');
  _amount := COALESCE(_rule.monthly_amount, 0) * (1 - _pct / 100);
  IF _amount < 0 THEN _amount := 0; END IF;
  INSERT INTO public.transport_fees (
    enrollment_id, route_id, student_id, school_id, academic_year_id, amount_due, due_date, month_index, is_paid
  ) VALUES (
    _enroll.id, _rule.route_id, _student_id, _student.school_id, _academic_year_id,
    _amount, _due_date, _month_idx, false
  );
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_meal_fee_for_rule_period(
  _student_id uuid, _academic_year_id uuid, _charge_rule_id uuid, _period_index integer
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _student record; _rule record; _year record; _enroll record;
  _winning_rule_id uuid; _due_date date; _month_idx integer; _has_existing boolean;
  _amount numeric; _pct numeric;
BEGIN
  IF _period_index IS NULL OR _period_index < 0 THEN RETURN 0; END IF;
  SELECT s.id, s.school_id, s.classroom_id INTO _student FROM public.students s WHERE s.id = _student_id;
  IF _student IS NULL THEN RETURN 0; END IF;
  SELECT r.* INTO _rule FROM public.meal_charge_rules r WHERE r.id = _charge_rule_id AND r.school_id = _student.school_id;
  IF _rule IS NULL THEN RETURN 0; END IF;
  IF _rule.academic_year_id IS NOT NULL AND _rule.academic_year_id IS DISTINCT FROM _academic_year_id THEN RETURN 0; END IF;
  IF _period_index > COALESCE(_rule.months_count, 1) - 1 THEN RETURN 0; END IF;
  _winning_rule_id := public.resolve_meal_charge_rule_id_for_student(_student_id, _rule.meal_program_id, _academic_year_id);
  IF _winning_rule_id IS DISTINCT FROM _charge_rule_id THEN RETURN 0; END IF;
  SELECT * INTO _enroll FROM public.meal_enrollments e
  WHERE e.student_id = _student_id AND e.meal_program_id = _rule.meal_program_id AND e.school_id = _student.school_id
    AND COALESCE(e.status, '') = 'ACTIVE' LIMIT 1;
  IF _enroll IS NULL THEN RETURN 0; END IF;
  SELECT * INTO _year FROM public.academic_years WHERE id = _academic_year_id;
  IF _year IS NULL THEN RETURN 0; END IF;
  _due_date := public.charge_rule_period_due_date(
    _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
    _period_index, _rule.recurrence, _rule.due_day
  );
  IF _due_date IS NULL THEN RETURN 0; END IF;
  _month_idx := EXTRACT(MONTH FROM _due_date)::int;
  SELECT EXISTS (
    SELECT 1 FROM public.meal_fees mf
    WHERE mf.enrollment_id = _enroll.id AND mf.academic_year_id = _academic_year_id AND mf.due_date = _due_date
  ) INTO _has_existing;
  IF _has_existing THEN RETURN 0; END IF;
  _pct := public.family_discount_percentage_for_student(_student.school_id, _student_id, 'meal');
  _amount := COALESCE(_rule.monthly_amount, 0) * (1 - _pct / 100);
  IF _amount < 0 THEN _amount := 0; END IF;
  INSERT INTO public.meal_fees (
    enrollment_id, meal_program_id, student_id, school_id, academic_year_id, amount_due, due_date, month_index, is_paid
  ) VALUES (
    _enroll.id, _rule.meal_program_id, _student_id, _student.school_id, _academic_year_id,
    _amount, _due_date, _month_idx, false
  );
  RETURN 1;
END;
$$;

-- Eventos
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
  IF upper(trim(coalesce(_evt.audience, ''))) = 'STAFF' THEN
    DELETE FROM public.event_fees ef WHERE ef.event_id = _event_id AND ef.is_paid = false;
    RETURN 0;
  END IF;
  SELECT r.* INTO _rule FROM public.event_charge_rules r WHERE r.event_id = _event_id LIMIT 1;
  IF NOT FOUND THEN
    DELETE FROM public.event_fees ef WHERE ef.event_id = _event_id AND ef.is_paid = false;
    RETURN 0;
  END IF;
  DELETE FROM public.event_fees ef WHERE ef.event_id = _event_id AND ef.is_paid = false;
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
  ) q;
  GET DIAGNOSTICS _ins = ROW_COUNT;
  RETURN _ins;
END;
$$;

-- Matrículas
CREATE OR REPLACE FUNCTION public.tg_generate_enrollment_fee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _settings jsonb;
  _new_fee numeric;
  _renewal_fee numeric;
  _fee_type text;
  _amount numeric;
  _prior_count integer;
  _rule record;
  _due_days integer;
  _pct numeric;
BEGIN
  IF NEW.status <> 'ACTIVE' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'ACTIVE' THEN RETURN NEW; END IF;

  SELECT s.id, s.school_id, s.classroom_id INTO _student
  FROM public.students s WHERE s.id = NEW.student_id;
  IF _student.school_id IS NULL THEN RETURN NEW; END IF;

  IF EXISTS (SELECT 1 FROM public.enrollment_fees WHERE enrollment_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO _prior_count
  FROM public.enrollments e
  WHERE e.student_id = NEW.student_id
    AND e.id <> NEW.id
    AND COALESCE(e.academic_year_id::text,'') <> COALESCE(NEW.academic_year_id::text,'');

  IF _prior_count > 0 THEN _fee_type := 'RENEWAL'; ELSE _fee_type := 'NEW'; END IF;

  SELECT r.* INTO _rule
  FROM public.enrollment_charge_rules r
  WHERE r.school_id = _student.school_id
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM NEW.academic_year_id)
    AND (
      r.target_scope = 'all_enrolled'
      OR (
        r.target_scope = 'classrooms' AND _student.classroom_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.enrollment_charge_rule_classrooms c
          WHERE c.charge_rule_id = r.id AND c.classroom_id = _student.classroom_id
        )
      )
      OR (
        r.target_scope = 'students'
        AND EXISTS (
          SELECT 1 FROM public.enrollment_charge_rule_students s
          WHERE s.charge_rule_id = r.id AND s.student_id = NEW.student_id
        )
      )
    )
  ORDER BY
    CASE r.target_scope WHEN 'students' THEN 3 WHEN 'classrooms' THEN 2 ELSE 1 END DESC,
    r.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    _due_days := COALESCE(_rule.due_offset_days, 15);
    IF _fee_type = 'RENEWAL' THEN _amount := COALESCE(_rule.amount_renewal, 0);
    ELSE _amount := COALESCE(_rule.amount_new, 0); END IF;
  ELSE
    _due_days := 15;
    SELECT settings INTO _settings FROM public.schools WHERE id = _student.school_id;
    _new_fee := COALESCE((_settings->>'enrollment_fee_new')::numeric, 0);
    _renewal_fee := COALESCE((_settings->>'enrollment_fee_renewal')::numeric, 0);
    IF _fee_type = 'RENEWAL' THEN _amount := _renewal_fee; ELSE _amount := _new_fee; END IF;
  END IF;

  IF _amount IS NULL OR _amount <= 0 THEN RETURN NEW; END IF;

  _pct := public.family_discount_percentage_for_student(_student.school_id, NEW.student_id, 'enrollment');
  _amount := GREATEST(0, _amount * (1 - _pct / 100));

  INSERT INTO public.enrollment_fees (
    school_id, student_id, enrollment_id, academic_year_id,
    fee_type, amount_due, due_date, is_paid
  ) VALUES (
    _student.school_id, NEW.student_id, NEW.id, NEW.academic_year_id,
    _fee_type, _amount, CURRENT_DATE + _due_days, false
  );
  RETURN NEW;
END;
$$;

SELECT public.recalculate_unpaid_tuition_sibling_discounts(NULL);

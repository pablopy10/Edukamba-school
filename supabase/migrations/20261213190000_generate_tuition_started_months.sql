-- Gerar propinas dos meses já iniciados (dia 1+), usando billing_start/end.
-- Não saltar Nov/Dez só porque o vencimento nominal cai depois de academic_years.end_date.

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
  _sibling_count integer;
  _family_rule record;
  _override record;
  _i integer;
  _due_date date;
  _month_idx integer;
  _created_count integer := 0;
  _step integer := 1;
  _has_existing boolean;
  _today date := (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date;
  _today_month date;
  _period_month date;
  _nominal date;
  _n integer;
  _start_abs integer;
  _end_abs integer;
BEGIN
  _today_month := date_trunc('month', _today)::date;

  SELECT s.id, s.school_id, s.parent_id, c.grade_level, s.classroom_id
  INTO _student
  FROM public.students s
  LEFT JOIN public.classrooms c ON c.id = s.classroom_id
  WHERE s.id = _student_id;

  IF _student IS NULL THEN
    RETURN 0;
  END IF;

  _rule := NULL;

  SELECT fr.* INTO _rule
  FROM public.fee_rules fr
  INNER JOIN public.fee_rule_students fs ON fs.fee_rule_id = fr.id AND fs.student_id = _student_id
  WHERE fr.school_id = _student.school_id
    AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
  ORDER BY fr.academic_year_id NULLS LAST
  LIMIT 1;

  IF _rule IS NULL AND _student.classroom_id IS NOT NULL THEN
    SELECT fr.* INTO _rule
    FROM public.fee_rules fr
    INNER JOIN public.fee_rule_classrooms fc ON fc.fee_rule_id = fr.id AND fc.classroom_id = _student.classroom_id
    WHERE fr.school_id = _student.school_id
      AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
    ORDER BY fr.academic_year_id NULLS LAST
    LIMIT 1;
  END IF;

  IF _rule IS NULL AND _student.grade_level IS NOT NULL THEN
    SELECT fr.* INTO _rule
    FROM public.fee_rules fr
    WHERE fr.school_id = _student.school_id
      AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
      AND fr.target_scope = 'grade_level'
      AND fr.grade_level = _student.grade_level
    ORDER BY fr.academic_year_id NULLS LAST
    LIMIT 1;
  END IF;

  IF _rule IS NULL THEN
    RETURN 0;
  END IF;

  SELECT * INTO _year FROM public.academic_years WHERE id = _academic_year_id;
  IF _year IS NULL THEN
    RETURN 0;
  END IF;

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
  ELSIF _student.parent_id IS NOT NULL THEN
    SELECT COUNT(*) INTO _sibling_count
    FROM public.students
    WHERE parent_id = _student.parent_id
      AND school_id = _student.school_id;

    IF _sibling_count >= 2 THEN
      SELECT pos INTO _i FROM (
        SELECT id, ROW_NUMBER() OVER (ORDER BY created_at) AS pos
        FROM public.students
        WHERE parent_id = _student.parent_id
          AND school_id = _student.school_id
      ) t WHERE id = _student_id;

      IF _i >= 2 THEN
        SELECT * INTO _family_rule
        FROM public.family_discount_rules
        WHERE school_id = _student.school_id
          AND sibling_position <= _i
        ORDER BY sibling_position DESC
        LIMIT 1;

        IF _family_rule IS NOT NULL THEN
          _discount_percentage := _family_rule.discount_percentage;
        END IF;
      END IF;
    END IF;
  END IF;

  _final_amount := _rule.monthly_amount * (1 - _discount_percentage / 100) - _discount_fixed;
  IF _final_amount < 0 THEN _final_amount := 0; END IF;

  _step := CASE COALESCE(_rule.recurrence, 'monthly')
    WHEN 'quarterly' THEN 3
    WHEN 'semester' THEN 6
    WHEN 'yearly' THEN 12
    ELSE 1
  END;

  _n := GREATEST(COALESCE(_rule.months_count, 1), 1);
  IF _rule.billing_start_date IS NOT NULL AND _rule.billing_end_date IS NOT NULL THEN
    _start_abs := EXTRACT(YEAR FROM _rule.billing_start_date)::int * 12
      + EXTRACT(MONTH FROM _rule.billing_start_date)::int;
    _end_abs := EXTRACT(YEAR FROM _rule.billing_end_date)::int * 12
      + EXTRACT(MONTH FROM _rule.billing_end_date)::int;
    IF _end_abs >= _start_abs THEN
      _n := GREATEST(_n, 1 + ((_end_abs - _start_abs) / _step));
    END IF;
  END IF;

  FOR _i IN 0.._n - 1 LOOP
    _due_date := public.charge_rule_period_due_date(
      _rule.billing_start_date,
      _rule.start_month,
      _year.start_date,
      _year.end_date,
      _i,
      _rule.recurrence,
      _rule.due_day
    );

    IF _rule.billing_start_date IS NOT NULL THEN
      _period_month := (date_trunc('month', _rule.billing_start_date)::date
        + ((_i * _step) || ' months')::interval)::date;
    ELSE
      _period_month := make_date(
        EXTRACT(YEAR FROM _year.start_date)::int + ((_rule.start_month - 1 + _i * _step) / 12),
        ((_rule.start_month - 1 + _i * _step) % 12) + 1,
        1
      );
    END IF;

    IF _due_date IS NULL THEN
      _nominal := make_date(
        EXTRACT(YEAR FROM _period_month)::int,
        EXTRACT(MONTH FROM _period_month)::int,
        LEAST(GREATEST(COALESCE(_rule.due_day, 10), 1), 28)
      );
      IF _year.end_date IS NOT NULL
         AND date_trunc('month', _period_month)::date > date_trunc('month', _year.end_date)::date THEN
        CONTINUE;
      END IF;
      IF _year.end_date IS NOT NULL AND _nominal > _year.end_date THEN
        _due_date := _year.end_date;
      ELSIF _year.start_date IS NOT NULL AND _nominal < _year.start_date THEN
        _due_date := _year.start_date;
      ELSE
        _due_date := _nominal;
      END IF;
    END IF;

    _month_idx := EXTRACT(MONTH FROM _period_month)::int;

    IF NOT (
      _force_all
      OR COALESCE(_rule.generate_all_upfront, false)
      OR _period_month <= _today_month
    ) THEN
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.student_fees sf
      WHERE sf.student_id = _student_id
        AND sf.academic_year_id = _academic_year_id
        AND sf.month_index = _month_idx
    ) INTO _has_existing;

    IF _has_existing THEN
      CONTINUE;
    END IF;

    INSERT INTO public.student_fees (
      student_id, academic_year_id, amount_due, due_date, month_index, is_paid
    )
    VALUES (
      _student_id, _academic_year_id, _final_amount, _due_date, _month_idx, false
    );
    _created_count := _created_count + 1;
  END LOOP;

  RETURN _created_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_student_fees_for_year(uuid, uuid, boolean)
  TO authenticated;

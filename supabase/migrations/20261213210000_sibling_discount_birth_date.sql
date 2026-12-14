-- Posição de irmãos: mais velho (birth_date) = 1.º, sem desconto.
-- Na geração, o desconto familiar aplica-se ao valor-base mesmo no fallback.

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
  _sibling_count integer;
  _family_rule record;
  _override record;
  _i integer;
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

  IF _student IS NULL THEN
    RETURN 0;
  END IF;

  SELECT * INTO _year FROM public.academic_years WHERE id = _academic_year_id;
  IF _year IS NULL THEN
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
    SELECT fr.* INTO _rule
    FROM public.fee_rules fr
    WHERE fr.school_id = _student.school_id
      AND (fr.academic_year_id = _academic_year_id OR fr.academic_year_id IS NULL)
    ORDER BY (fr.academic_year_id IS NOT NULL) DESC, fr.created_at DESC
    LIMIT 1;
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
        SELECT id, ROW_NUMBER() OVER (
          ORDER BY birth_date ASC NULLS LAST, created_at ASC
        ) AS pos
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

  SELECT sf.amount_due INTO _prior
  FROM public.student_fees sf
  WHERE sf.student_id = _student_id
    AND sf.academic_year_id = _academic_year_id
  ORDER BY sf.due_date DESC
  LIMIT 1;

  IF _prior IS NOT NULL THEN
    _base_amount := _prior;
  ELSIF _rule IS NOT NULL THEN
    _base_amount := _rule.monthly_amount;
  ELSE
    RETURN 0;
  END IF;

  -- Só aplica % se o valor-base ainda é o da regra (não uma propina já descontada).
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
    _due_date := make_date(
      EXTRACT(YEAR FROM _period_month)::int,
      _month_idx,
      _due_day
    );
    IF _year.end_date IS NOT NULL AND _due_date > _year.end_date THEN
      _due_date := _year.end_date;
    END IF;
    IF _year.start_date IS NOT NULL AND _due_date < _year.start_date THEN
      _due_date := _year.start_date;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.student_fees sf
      WHERE sf.student_id = _student_id
        AND sf.academic_year_id = _academic_year_id
        AND sf.month_index = _month_idx
    ) INTO _has_existing;

    IF NOT _has_existing THEN
      INSERT INTO public.student_fees (
        student_id, academic_year_id, amount_due, due_date, month_index, is_paid
      ) VALUES (
        _student_id, _academic_year_id, _final_amount, _due_date, _month_idx, false
      );
      _created_count := _created_count + 1;
    END IF;

    _period_month := (_period_month + INTERVAL '1 month')::date;
  END LOOP;

  RETURN _created_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_student_fees_for_year(uuid, uuid, boolean)
  TO authenticated;

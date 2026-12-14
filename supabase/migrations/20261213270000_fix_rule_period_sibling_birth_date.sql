-- Desconto familiar na geração por regra: posição por birth_date (mais velho = 1.º, sem %).
-- Alinha generate_student_fee_for_rule_period com generate_student_fees_for_year.
-- Recalcula amount_due de propinas em aberto (não pagas) com a lógica correcta.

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
  _sibling_count integer;
  _family_rule record;
  _override record;
  _pos integer;
  _due_date date;
  _month_idx integer;
  _has_existing boolean;
BEGIN
  IF _period_index IS NULL OR _period_index < 0 THEN
    RETURN 0;
  END IF;

  SELECT s.id, s.school_id, s.parent_id, c.grade_level, s.classroom_id
  INTO _student
  FROM public.students s
  LEFT JOIN public.classrooms c ON c.id = s.classroom_id
  WHERE s.id = _student_id;

  IF _student IS NULL THEN
    RETURN 0;
  END IF;

  SELECT * INTO _rule
  FROM public.fee_rules
  WHERE id = _fee_rule_id AND school_id = _student.school_id;

  IF _rule IS NULL THEN
    RETURN 0;
  END IF;

  IF _rule.academic_year_id IS NOT NULL AND _rule.academic_year_id IS DISTINCT FROM _academic_year_id THEN
    RETURN 0;
  END IF;

  _winning_rule_id := public.resolve_fee_rule_id_for_student(_student_id, _academic_year_id);
  IF _winning_rule_id IS DISTINCT FROM _fee_rule_id THEN
    RETURN 0;
  END IF;

  IF _period_index > _rule.months_count - 1 THEN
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
    WHERE parent_id = _student.parent_id AND school_id = _student.school_id;

    IF _sibling_count >= 2 THEN
      -- Mais velho (birth_date) = posição 1 → sem desconto familiar.
      SELECT pos INTO _pos FROM (
        SELECT id, ROW_NUMBER() OVER (
          ORDER BY birth_date ASC NULLS LAST, created_at ASC
        ) AS pos
        FROM public.students
        WHERE parent_id = _student.parent_id AND school_id = _student.school_id
      ) t WHERE id = _student_id;

      IF _pos >= 2 THEN
        SELECT * INTO _family_rule
        FROM public.family_discount_rules
        WHERE school_id = _student.school_id AND sibling_position <= _pos
        ORDER BY sibling_position DESC
        LIMIT 1;

        IF _family_rule IS NOT NULL THEN
          _discount_percentage := _family_rule.discount_percentage;
        END IF;
      END IF;
    END IF;
  END IF;

  _final_amount := _rule.monthly_amount * (1 - _discount_percentage / 100) - _discount_fixed;
  IF _final_amount < 0 THEN
    _final_amount := 0;
  END IF;

  _due_date := public.charge_rule_period_due_date(
    _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
    _period_index, _rule.recurrence, _rule.due_day
  );

  IF _due_date IS NULL THEN
    RETURN 0;
  END IF;

  _month_idx := EXTRACT(MONTH FROM _due_date)::int;

  SELECT EXISTS (
    SELECT 1 FROM public.student_fees sf
    WHERE sf.student_id = _student_id
      AND sf.academic_year_id = _academic_year_id
      AND sf.due_date = _due_date
  ) INTO _has_existing;

  IF _has_existing THEN
    RETURN 0;
  END IF;

  INSERT INTO public.student_fees (student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
  VALUES (_student_id, _academic_year_id, _final_amount, _due_date, _month_idx, false);

  RETURN 1;
END;
$$;

-- Recalcula valores de propinas NÃO pagas com desconto familiar por birth_date.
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
  _sibling_count integer;
  _family_rule record;
  _override record;
  _pos integer;
  _updated integer := 0;
BEGIN
  FOR _fee IN
    SELECT sf.id, sf.student_id, sf.academic_year_id, sf.amount_due
    FROM public.student_fees sf
    INNER JOIN public.students s ON s.id = sf.student_id
    WHERE COALESCE(sf.is_paid, false) = false
      AND (_school_id IS NULL OR s.school_id = _school_id)
  LOOP
    SELECT s.id, s.school_id, s.parent_id
    INTO _student
    FROM public.students s
    WHERE s.id = _fee.student_id;

    IF _student IS NULL THEN
      CONTINUE;
    END IF;

    _rule_id := public.resolve_fee_rule_id_for_student(_fee.student_id, _fee.academic_year_id);
    IF _rule_id IS NULL THEN
      CONTINUE;
    END IF;

    SELECT * INTO _rule FROM public.fee_rules WHERE id = _rule_id;
    IF _rule IS NULL THEN
      CONTINUE;
    END IF;

    _discount_percentage := 0;
    _discount_fixed := 0;

    SELECT * INTO _override
    FROM public.student_discounts
    WHERE student_id = _fee.student_id
      AND (academic_year_id = _fee.academic_year_id OR academic_year_id IS NULL)
      AND is_active = true
    ORDER BY academic_year_id NULLS LAST
    LIMIT 1;

    IF _override IS NOT NULL THEN
      _discount_percentage := COALESCE(_override.discount_percentage, 0);
      _discount_fixed := COALESCE(_override.discount_fixed_amount, 0);
    ELSIF _student.parent_id IS NOT NULL THEN
      SELECT COUNT(*) INTO _sibling_count
      FROM public.students
      WHERE parent_id = _student.parent_id AND school_id = _student.school_id;

      IF _sibling_count >= 2 THEN
        SELECT pos INTO _pos FROM (
          SELECT id, ROW_NUMBER() OVER (
            ORDER BY birth_date ASC NULLS LAST, created_at ASC
          ) AS pos
          FROM public.students
          WHERE parent_id = _student.parent_id AND school_id = _student.school_id
        ) t WHERE id = _fee.student_id;

        IF _pos >= 2 THEN
          SELECT * INTO _family_rule
          FROM public.family_discount_rules
          WHERE school_id = _student.school_id AND sibling_position <= _pos
          ORDER BY sibling_position DESC
          LIMIT 1;
          IF _family_rule IS NOT NULL THEN
            _discount_percentage := _family_rule.discount_percentage;
          END IF;
        END IF;
      END IF;
    END IF;

    _final_amount := _rule.monthly_amount * (1 - _discount_percentage / 100) - _discount_fixed;
    IF _final_amount < 0 THEN
      _final_amount := 0;
    END IF;

    IF _fee.amount_due IS DISTINCT FROM _final_amount THEN
      UPDATE public.student_fees
      SET amount_due = _final_amount
      WHERE id = _fee.id;
      _updated := _updated + 1;
    END IF;
  END LOOP;

  RETURN _updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_student_fee_for_rule_period(uuid, uuid, uuid, integer)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_unpaid_tuition_sibling_discounts(uuid)
  TO authenticated;

-- Aplica já às propinas em aberto (todas as escolas).
SELECT public.recalculate_unpaid_tuition_sibling_discounts(NULL);

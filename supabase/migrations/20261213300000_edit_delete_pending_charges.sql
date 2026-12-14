-- Editar / remover cobranças pendentes (sem fatura / sem pagamento validado).
-- Corrige o DELETE do sync do ledger para CANCELLED (não hard-delete).

CREATE OR REPLACE FUNCTION public.upsert_billing_item_from_legacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_table text := TG_TABLE_NAME;
  v_school uuid;
  v_guardian uuid;
  v_module text;
  v_source_ref uuid;
  v_desc text;
  v_base numeric(14,2);
  v_discount numeric(14,2) := 0;
  v_fine numeric(14,2) := 0;
  v_status text;
  v_ref_month text;
  v_existing uuid;
  v_rule_id uuid;
  v_rule_amount numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.billing_items
    SET status = 'CANCELLED', updated_at = now()
    WHERE legacy_fee_table = v_table
      AND legacy_fee_id = OLD.id
      AND status = 'PENDING';
    RETURN OLD;
  END IF;

  SELECT school_id, parent_id INTO v_school, v_guardian
  FROM public.students WHERE id = NEW.student_id;

  v_base := GREATEST(0, COALESCE(NEW.amount_due, 0));
  v_status := CASE WHEN COALESCE(NEW.is_paid, false) THEN 'PAID' ELSE 'PENDING' END;
  v_ref_month := to_char(NEW.due_date, 'YYYY-MM');

  IF v_table = 'student_fees' THEN
    v_module := 'tuition';
    v_source_ref := NEW.academic_year_id;
    v_school := COALESCE(v_school, (SELECT school_id FROM public.students WHERE id = NEW.student_id));
    v_fine := GREATEST(
      0,
      COALESCE(NEW.late_fee_amount, 0)
        + COALESCE(NULLIF(to_jsonb(NEW)->>'interest_amount', '')::numeric, 0)
    );
    v_desc := 'Propina ' || COALESCE((ARRAY[
      'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
      'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'
    ])[NEW.month_index], '');

    BEGIN
      v_rule_id := public.resolve_fee_rule_id_for_student(NEW.student_id, NEW.academic_year_id);
      IF v_rule_id IS NOT NULL THEN
        SELECT monthly_amount INTO v_rule_amount FROM public.fee_rules WHERE id = v_rule_id;
        IF v_rule_amount IS NOT NULL AND v_rule_amount > v_base + 0.009 THEN
          v_discount := ROUND(v_rule_amount - v_base, 2);
          v_base := v_rule_amount;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_discount := 0;
    END;
  ELSIF v_table = 'transport_fees' THEN
    v_module := 'transport'; v_school := NEW.school_id; v_source_ref := NEW.route_id; v_desc := 'Transporte';
  ELSIF v_table = 'activity_fees' THEN
    v_module := 'extracurricular'; v_school := NEW.school_id; v_source_ref := NEW.activity_id; v_desc := 'Extracurricular';
  ELSIF v_table = 'meal_fees' THEN
    v_module := 'meal'; v_school := NEW.school_id; v_source_ref := NEW.meal_program_id; v_desc := 'Refeição';
  ELSIF v_table = 'enrollment_fees' THEN
    v_module := 'enrollment'; v_school := NEW.school_id; v_source_ref := NEW.enrollment_id;
    v_desc := COALESCE('Matrícula - ' || NEW.fee_type, 'Matrícula');
    v_ref_month := NULL;
  ELSIF v_table = 'event_fees' THEN
    v_module := 'event'; v_school := NEW.school_id; v_source_ref := NEW.event_id; v_desc := 'Evento';
  ELSE
    RETURN NEW;
  END IF;

  IF v_school IS NULL THEN RETURN NEW; END IF;

  SELECT id INTO v_existing
  FROM public.billing_items
  WHERE legacy_fee_table = v_table AND legacy_fee_id = NEW.id
  LIMIT 1;

  IF v_existing IS NOT NULL THEN
    UPDATE public.billing_items SET
      base_amount = v_base,
      discount_amount = v_discount,
      fine_amount = v_fine,
      due_date = NEW.due_date,
      description = trim(v_desc),
      reference_month = v_ref_month,
      guardian_id = COALESCE(v_guardian, guardian_id),
      status = CASE WHEN status IN ('INVOICED', 'PAID', 'CANCELLED') THEN status ELSE v_status END,
      paid_at = CASE WHEN v_status = 'PAID' THEN COALESCE(paid_at, now()) ELSE paid_at END,
      updated_at = now()
    WHERE id = v_existing
      AND status NOT IN ('INVOICED', 'PAID', 'CANCELLED');
  ELSE
    INSERT INTO public.billing_items (
      school_id, student_id, guardian_id, source_module, source_reference_id,
      legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
      base_amount, discount_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
    ) VALUES (
      v_school, NEW.student_id, v_guardian, v_module, v_source_ref,
      v_table, NEW.id, trim(v_desc), v_ref_month, NEW.due_date,
      v_base, v_discount, v_fine, 'ISE',
      CASE WHEN v_module = 'transport' THEN 'M04' ELSE 'M11' END,
      v_status,
      CASE WHEN v_status = 'PAID' THEN now() ELSE NULL END
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._pending_charge_legacy_table(_kind text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(trim(_kind))
    WHEN 'fee' THEN 'student_fees'
    WHEN 'tuition' THEN 'student_fees'
    WHEN 'activity' THEN 'activity_fees'
    WHEN 'transport' THEN 'transport_fees'
    WHEN 'meal' THEN 'meal_fees'
    WHEN 'event' THEN 'event_fees'
    WHEN 'enrollment' THEN 'enrollment_fees'
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public._assert_pending_charge_mutable(
  _kind text,
  _fee_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_table text;
  v_paid boolean;
  v_school uuid;
  v_bi_status text;
  v_has_validated boolean;
BEGIN
  IF NOT public.auth_can_manage_school_payments()
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão para editar cobranças';
  END IF;

  v_table := public._pending_charge_legacy_table(_kind);
  IF v_table IS NULL OR _fee_id IS NULL THEN
    RAISE EXCEPTION 'Cobrança inválida';
  END IF;

  IF v_table = 'student_fees' THEN
    SELECT COALESCE(sf.is_paid, false), s.school_id
    INTO v_paid, v_school
    FROM public.student_fees sf
    JOIN public.students s ON s.id = sf.student_id
    WHERE sf.id = _fee_id;
  ELSIF v_table = 'activity_fees' THEN
    SELECT COALESCE(is_paid, false), school_id INTO v_paid, v_school FROM public.activity_fees WHERE id = _fee_id;
  ELSIF v_table = 'transport_fees' THEN
    SELECT COALESCE(is_paid, false), school_id INTO v_paid, v_school FROM public.transport_fees WHERE id = _fee_id;
  ELSIF v_table = 'meal_fees' THEN
    SELECT COALESCE(is_paid, false), school_id INTO v_paid, v_school FROM public.meal_fees WHERE id = _fee_id;
  ELSIF v_table = 'event_fees' THEN
    SELECT COALESCE(is_paid, false), school_id INTO v_paid, v_school FROM public.event_fees WHERE id = _fee_id;
  ELSIF v_table = 'enrollment_fees' THEN
    SELECT COALESCE(is_paid, false), school_id INTO v_paid, v_school FROM public.enrollment_fees WHERE id = _fee_id;
  END IF;

  IF v_school IS NULL THEN
    RAISE EXCEPTION 'Cobrança não encontrada';
  END IF;

  IF public.get_my_school() IS DISTINCT FROM v_school
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão nesta escola';
  END IF;

  IF v_paid THEN
    RAISE EXCEPTION 'Não é possível alterar uma cobrança já paga';
  END IF;

  SELECT bi.status INTO v_bi_status
  FROM public.billing_items bi
  WHERE bi.legacy_fee_table = v_table
    AND bi.legacy_fee_id = _fee_id
    AND bi.status <> 'CANCELLED'
  LIMIT 1;

  IF v_bi_status IN ('INVOICED', 'PAID') THEN
    RAISE EXCEPTION 'Cobrança já faturada — use nota de crédito / estorno';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.status = 'validado'
      AND (
        (v_table = 'student_fees' AND p.student_fee_id = _fee_id)
        OR (v_table = 'activity_fees' AND p.activity_fee_id = _fee_id)
        OR (v_table = 'transport_fees' AND p.transport_fee_id = _fee_id)
        OR (v_table = 'meal_fees' AND p.meal_fee_id = _fee_id)
        OR (v_table = 'event_fees' AND p.event_fee_id = _fee_id)
        OR (v_table = 'enrollment_fees' AND p.enrollment_fee_id = _fee_id)
      )
  ) INTO v_has_validated;

  IF v_has_validated THEN
    RAISE EXCEPTION 'Existe pagamento validado associado — não é possível editar/remover';
  END IF;

  RETURN v_table;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_pending_charge(
  p_kind text,
  p_fee_id uuid,
  p_amount_due numeric,
  p_due_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_table text;
  v_amount numeric;
  v_month int;
BEGIN
  v_table := public._assert_pending_charge_mutable(p_kind, p_fee_id);
  v_amount := GREATEST(0, ROUND(COALESCE(p_amount_due, 0), 2));

  IF v_table = 'student_fees' THEN
    v_month := CASE WHEN p_due_date IS NOT NULL THEN EXTRACT(MONTH FROM p_due_date)::int ELSE NULL END;
    UPDATE public.student_fees SET
      amount_due = v_amount,
      due_date = COALESCE(p_due_date, due_date),
      month_index = COALESCE(v_month, month_index)
    WHERE id = p_fee_id;
  ELSIF v_table = 'activity_fees' THEN
    v_month := CASE WHEN p_due_date IS NOT NULL THEN EXTRACT(MONTH FROM p_due_date)::int ELSE NULL END;
    UPDATE public.activity_fees SET
      amount_due = v_amount,
      due_date = COALESCE(p_due_date, due_date),
      month_index = COALESCE(v_month, month_index)
    WHERE id = p_fee_id;
  ELSIF v_table = 'transport_fees' THEN
    v_month := CASE WHEN p_due_date IS NOT NULL THEN EXTRACT(MONTH FROM p_due_date)::int ELSE NULL END;
    UPDATE public.transport_fees SET
      amount_due = v_amount,
      due_date = COALESCE(p_due_date, due_date),
      month_index = COALESCE(v_month, month_index)
    WHERE id = p_fee_id;
  ELSIF v_table = 'meal_fees' THEN
    v_month := CASE WHEN p_due_date IS NOT NULL THEN EXTRACT(MONTH FROM p_due_date)::int ELSE NULL END;
    UPDATE public.meal_fees SET
      amount_due = v_amount,
      due_date = COALESCE(p_due_date, due_date),
      month_index = COALESCE(v_month, month_index)
    WHERE id = p_fee_id;
  ELSIF v_table = 'event_fees' THEN
    v_month := CASE WHEN p_due_date IS NOT NULL THEN EXTRACT(MONTH FROM p_due_date)::int ELSE NULL END;
    UPDATE public.event_fees SET
      amount_due = v_amount,
      due_date = COALESCE(p_due_date, due_date),
      month_index = COALESCE(v_month, month_index)
    WHERE id = p_fee_id;
  ELSIF v_table = 'enrollment_fees' THEN
    UPDATE public.enrollment_fees SET
      amount_due = v_amount,
      due_date = COALESCE(p_due_date, due_date)
    WHERE id = p_fee_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'fee_id', p_fee_id, 'amount_due', v_amount);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_pending_charge(
  p_kind text,
  p_fee_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_table text;
BEGIN
  v_table := public._assert_pending_charge_mutable(p_kind, p_fee_id);

  -- Remover rascunhos de pagamento não validados
  IF v_table = 'student_fees' THEN
    DELETE FROM public.payments WHERE student_fee_id = p_fee_id AND status IS DISTINCT FROM 'validado';
    DELETE FROM public.student_fees WHERE id = p_fee_id AND COALESCE(is_paid, false) = false;
  ELSIF v_table = 'activity_fees' THEN
    DELETE FROM public.payments WHERE activity_fee_id = p_fee_id AND status IS DISTINCT FROM 'validado';
    DELETE FROM public.activity_fees WHERE id = p_fee_id AND COALESCE(is_paid, false) = false;
  ELSIF v_table = 'transport_fees' THEN
    DELETE FROM public.payments WHERE transport_fee_id = p_fee_id AND status IS DISTINCT FROM 'validado';
    DELETE FROM public.transport_fees WHERE id = p_fee_id AND COALESCE(is_paid, false) = false;
  ELSIF v_table = 'meal_fees' THEN
    DELETE FROM public.payments WHERE meal_fee_id = p_fee_id AND status IS DISTINCT FROM 'validado';
    DELETE FROM public.meal_fees WHERE id = p_fee_id AND COALESCE(is_paid, false) = false;
  ELSIF v_table = 'event_fees' THEN
    DELETE FROM public.payments WHERE event_fee_id = p_fee_id AND status IS DISTINCT FROM 'validado';
    DELETE FROM public.event_fees WHERE id = p_fee_id AND COALESCE(is_paid, false) = false;
  ELSIF v_table = 'enrollment_fees' THEN
    DELETE FROM public.payments WHERE enrollment_fee_id = p_fee_id AND status IS DISTINCT FROM 'validado';
    DELETE FROM public.enrollment_fees WHERE id = p_fee_id AND COALESCE(is_paid, false) = false;
  END IF;

  RETURN jsonb_build_object('ok', true, 'fee_id', p_fee_id, 'deleted', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_pending_charge(text, uuid, numeric, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_pending_charge(text, uuid) TO authenticated;

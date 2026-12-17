-- Multas por tipo de cobrança: a escola escolhe o âmbito em settings.late_fee_scopes
-- Default (quando ausente): só propinas (tuition=true).

ALTER TABLE public.activity_fees
  ADD COLUMN IF NOT EXISTS late_fee_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS late_fee_applied_at timestamptz;

ALTER TABLE public.transport_fees
  ADD COLUMN IF NOT EXISTS late_fee_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS late_fee_applied_at timestamptz;

ALTER TABLE public.meal_fees
  ADD COLUMN IF NOT EXISTS late_fee_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS late_fee_applied_at timestamptz;

ALTER TABLE public.event_fees
  ADD COLUMN IF NOT EXISTS late_fee_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS late_fee_applied_at timestamptz;

CREATE OR REPLACE FUNCTION public.apply_monthly_late_fees()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school RECORD;
  v_enabled boolean;
  v_type text;
  v_value numeric;
  v_scopes jsonb;
  v_total_schools integer := 0;
  v_total_fees integer := 0;
  v_school_count integer;
  v_fee numeric;
BEGIN
  FOR v_school IN
    SELECT id, settings FROM public.schools
  LOOP
    v_enabled := COALESCE((v_school.settings->>'late_fee_enabled')::boolean, false);
    IF NOT v_enabled THEN
      CONTINUE;
    END IF;

    v_type := COALESCE(v_school.settings->>'late_fee_type', 'fixed');
    v_value := COALESCE((v_school.settings->>'late_fee_value')::numeric, 0);
    IF v_value <= 0 THEN
      CONTINUE;
    END IF;

    v_scopes := COALESCE(v_school.settings->'late_fee_scopes', '{"tuition":true}'::jsonb);
    v_total_schools := v_total_schools + 1;
    v_school_count := 0;

    -- Propinas (default true se a chave não existir)
    IF COALESCE((v_scopes->>'tuition')::boolean, true) THEN
      WITH updated AS (
        UPDATE public.student_fees sf
        SET
          late_fee_amount = CASE
            WHEN v_type = 'percentage' THEN ROUND(sf.amount_due * v_value / 100.0, 2)
            ELSE v_value
          END,
          late_fee_applied_at = now()
        FROM public.students s
        WHERE sf.student_id = s.id
          AND s.school_id = v_school.id
          AND COALESCE(sf.is_paid, false) = false
          AND sf.due_date < CURRENT_DATE
          AND sf.late_fee_applied_at IS NULL
        RETURNING sf.id
      )
      SELECT count(*) INTO v_fee FROM updated;
      v_school_count := v_school_count + COALESCE(v_fee, 0);
    END IF;

    IF COALESCE((v_scopes->>'activity')::boolean, false) THEN
      WITH updated AS (
        UPDATE public.activity_fees af
        SET
          late_fee_amount = CASE
            WHEN v_type = 'percentage' THEN ROUND(af.amount_due * v_value / 100.0, 2)
            ELSE v_value
          END,
          late_fee_applied_at = now()
        WHERE af.school_id = v_school.id
          AND COALESCE(af.is_paid, false) = false
          AND af.due_date < CURRENT_DATE
          AND af.late_fee_applied_at IS NULL
        RETURNING af.id
      )
      SELECT count(*) INTO v_fee FROM updated;
      v_school_count := v_school_count + COALESCE(v_fee, 0);
    END IF;

    IF COALESCE((v_scopes->>'transport')::boolean, false) THEN
      WITH updated AS (
        UPDATE public.transport_fees tf
        SET
          late_fee_amount = CASE
            WHEN v_type = 'percentage' THEN ROUND(tf.amount_due * v_value / 100.0, 2)
            ELSE v_value
          END,
          late_fee_applied_at = now()
        WHERE tf.school_id = v_school.id
          AND COALESCE(tf.is_paid, false) = false
          AND tf.due_date < CURRENT_DATE
          AND tf.late_fee_applied_at IS NULL
        RETURNING tf.id
      )
      SELECT count(*) INTO v_fee FROM updated;
      v_school_count := v_school_count + COALESCE(v_fee, 0);
    END IF;

    IF COALESCE((v_scopes->>'meal')::boolean, false) THEN
      WITH updated AS (
        UPDATE public.meal_fees mf
        SET
          late_fee_amount = CASE
            WHEN v_type = 'percentage' THEN ROUND(mf.amount_due * v_value / 100.0, 2)
            ELSE v_value
          END,
          late_fee_applied_at = now()
        WHERE mf.school_id = v_school.id
          AND COALESCE(mf.is_paid, false) = false
          AND mf.due_date < CURRENT_DATE
          AND mf.late_fee_applied_at IS NULL
        RETURNING mf.id
      )
      SELECT count(*) INTO v_fee FROM updated;
      v_school_count := v_school_count + COALESCE(v_fee, 0);
    END IF;

    IF COALESCE((v_scopes->>'event')::boolean, false) THEN
      WITH updated AS (
        UPDATE public.event_fees ef
        SET
          late_fee_amount = CASE
            WHEN v_type = 'percentage' THEN ROUND(ef.amount_due * v_value / 100.0, 2)
            ELSE v_value
          END,
          late_fee_applied_at = now()
        WHERE ef.school_id = v_school.id
          AND COALESCE(ef.is_paid, false) = false
          AND ef.due_date < CURRENT_DATE
          AND ef.late_fee_applied_at IS NULL
        RETURNING ef.id
      )
      SELECT count(*) INTO v_fee FROM updated;
      v_school_count := v_school_count + COALESCE(v_fee, 0);
    END IF;

    v_total_fees := v_total_fees + v_school_count;
  END LOOP;

  RETURN jsonb_build_object(
    'schools_processed', v_total_schools,
    'fees_with_late_charge', v_total_fees,
    'run_at', now()
  );
END;
$$;

COMMENT ON FUNCTION public.apply_monthly_late_fees() IS
  'Aplica multa (fixo/%) a cobranças vencidas conforme settings.late_fee_scopes (tuition/activity/transport/meal/event). Idempotente via late_fee_applied_at.';

-- Sync fine_amount no ledger (inclui multa nas cobranças não-propina)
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
  v_fine := GREATEST(
    0,
    COALESCE(NULLIF(to_jsonb(NEW)->>'late_fee_amount', '')::numeric, 0)
      + COALESCE(NULLIF(to_jsonb(NEW)->>'interest_amount', '')::numeric, 0)
  );

  IF v_table = 'student_fees' THEN
    v_module := 'tuition';
    v_source_ref := NEW.academic_year_id;
    v_school := COALESCE(v_school, (SELECT school_id FROM public.students WHERE id = NEW.student_id));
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
    v_desc := public.enrollment_fee_description(NEW.fee_type);
    v_ref_month := NULL;
    v_fine := 0;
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
    UPDATE public.billing_items SET
      description = trim(v_desc),
      updated_at = now()
    WHERE id = v_existing
      AND status IN ('INVOICED', 'PAID', 'CANCELLED')
      AND description IS DISTINCT FROM trim(v_desc);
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

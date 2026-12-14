-- Desconto familiar: só com encarregado atribuído E 2+ irmãos na mesma escola.
-- Gravar base/desconto no ledger de propinas para auditabilidade.

-- Normalizar regras inválidas (posição < 2 nunca deve aplicar a filho único).
UPDATE public.family_discount_rules
SET sibling_position = 2
WHERE sibling_position < 2;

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

  SELECT s.parent_id INTO _parent_id
  FROM public.students s
  WHERE s.id = _student_id AND s.school_id = _school_id;

  -- Sem encarregado atribuído → sem desconto familiar.
  IF _parent_id IS NULL THEN
    RETURN 0;
  END IF;

  -- Encarregado tem de existir (perfil); senão trata-se como sem atribuição.
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _parent_id) THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*)::integer INTO _sibling_count
  FROM public.students s
  WHERE s.parent_id = _parent_id
    AND s.school_id = _school_id;

  -- Filho único (ou menos de 2 irmãos na escola) → sem desconto.
  IF _sibling_count IS NULL OR _sibling_count < 2 THEN
    RETURN 0;
  END IF;

  SELECT r.discount_percentage INTO _pct
  FROM public.family_discount_rules r
  WHERE r.school_id = _school_id
    AND r.sibling_position >= 2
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

COMMENT ON FUNCTION public.family_discount_percentage_for_student(uuid, uuid, text) IS
  'Desconto familiar (%) só se o aluno tiver encarregado (parent_id + perfil) e a família tiver 2+ filhos na escola; senão 0.';

-- Sync propinas: base = valor da regra; discount_amount = desconto familiar/manual aplicado.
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
    DELETE FROM public.billing_items
    WHERE legacy_fee_table = v_table AND legacy_fee_id = OLD.id;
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

    -- Separar base da regra vs desconto efectivamente aplicado no amount_due.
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
      status = CASE WHEN status IN ('INVOICED', 'PAID') THEN status ELSE v_status END,
      paid_at = CASE WHEN v_status = 'PAID' THEN COALESCE(paid_at, now()) ELSE paid_at END,
      updated_at = now()
    WHERE id = v_existing;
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

-- Recalcular propinas em aberto (remove desconto familiar indevido se existir).
SELECT public.recalculate_unpaid_tuition_sibling_discounts(NULL);

-- Corrigir ledger de propinas já sincronizadas: base = regra, desconto = diferença (total inalterado).
UPDATE public.billing_items bi
SET
  base_amount = fr.monthly_amount,
  discount_amount = GREATEST(0, ROUND(fr.monthly_amount - sf.amount_due, 2)),
  updated_at = now()
FROM public.student_fees sf
JOIN public.students s ON s.id = sf.student_id
JOIN LATERAL (
  SELECT monthly_amount
  FROM public.fee_rules
  WHERE id = public.resolve_fee_rule_id_for_student(sf.student_id, sf.academic_year_id)
) fr ON true
WHERE bi.legacy_fee_table = 'student_fees'
  AND bi.legacy_fee_id = sf.id
  AND fr.monthly_amount IS NOT NULL
  AND fr.monthly_amount > sf.amount_due + 0.009;

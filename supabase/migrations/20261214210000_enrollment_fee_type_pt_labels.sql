-- Descrições de matrícula: fee_type NEW/RENEWAL em português (Nova / Renovação).

CREATE OR REPLACE FUNCTION public.enrollment_fee_type_label(_fee_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE upper(trim(COALESCE(_fee_type, '')))
    WHEN 'RENEWAL' THEN 'Renovação'
    WHEN 'NEW' THEN 'Nova'
    ELSE NULLIF(trim(_fee_type), '')
  END;
$$;

CREATE OR REPLACE FUNCTION public.enrollment_fee_description(_fee_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN public.enrollment_fee_type_label(_fee_type) IS NULL THEN 'Matrícula'
    ELSE 'Matrícula - ' || public.enrollment_fee_type_label(_fee_type)
  END;
$$;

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
    v_desc := public.enrollment_fee_description(NEW.fee_type);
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

-- Corrigir descrições já gravadas com NEW / RENEWAL em inglês
UPDATE public.billing_items bi
SET
  description = public.enrollment_fee_description(ef.fee_type),
  updated_at = now()
FROM public.enrollment_fees ef
WHERE bi.legacy_fee_table = 'enrollment_fees'
  AND bi.legacy_fee_id = ef.id
  AND (
    bi.description ILIKE '%RENEWAL%'
    OR bi.description = 'Matrícula - NEW'
    OR bi.description = 'Matrícula - RENEWAL'
  );

-- Notificações diárias: rótulos PT nas matrículas
CREATE OR REPLACE FUNCTION public.process_daily_payment_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Lembrete: propina vence em 5 dias',
    'A propina de ' || s.full_name || ' (' || to_char(sf.amount_due, 'FM999G999G999') || ' AOA) vence em 5 dias.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE + 5
    AND s.school_id IS NOT NULL;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Propina vence hoje',
    'A propina de ' || s.full_name || ' vence hoje. Regularize para evitar multas/juros.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE
    AND s.school_id IS NOT NULL;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Propina em atraso (7 dias)',
    'A propina de ' || s.full_name || ' está em atraso há 7 dias.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE - 7
    AND s.school_id IS NOT NULL;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Propina em atraso grave (15 dias)',
    'A propina de ' || s.full_name || ' está em atraso há 15 dias. Contacte a secretaria para acordo.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE - 15
    AND s.school_id IS NOT NULL;

  INSERT INTO public.collection_message_outbox (school_id, student_id, parent_id, channel, template_key, payload)
  SELECT s.school_id, sf.student_id, s.parent_id, ch.channel,
    CASE
      WHEN sf.due_date = CURRENT_DATE + 5 THEN 'tuition_d_minus_5'
      WHEN sf.due_date = CURRENT_DATE THEN 'tuition_d0'
      WHEN sf.due_date = CURRENT_DATE - 7 THEN 'tuition_d_plus_7'
      ELSE 'tuition_d_plus_15'
    END,
    jsonb_build_object(
      'student_name', s.full_name,
      'amount_due', sf.amount_due,
      'due_date', sf.due_date,
      'late_fee_amount', COALESCE(sf.late_fee_amount, 0),
      'interest_amount', COALESCE(sf.interest_amount, 0)
    )
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  CROSS JOIN (VALUES ('whatsapp'), ('email')) AS ch(channel)
  WHERE COALESCE(sf.is_paid, false) = false
    AND s.school_id IS NOT NULL
    AND sf.due_date IN (CURRENT_DATE + 5, CURRENT_DATE, CURRENT_DATE - 7, CURRENT_DATE - 15)
    AND NOT EXISTS (
      SELECT 1 FROM public.collection_message_outbox o
      WHERE o.student_id = sf.student_id
        AND o.channel = ch.channel
        AND o.template_key = CASE
          WHEN sf.due_date = CURRENT_DATE + 5 THEN 'tuition_d_minus_5'
          WHEN sf.due_date = CURRENT_DATE THEN 'tuition_d0'
          WHEN sf.due_date = CURRENT_DATE - 7 THEN 'tuition_d_plus_7'
          ELSE 'tuition_d_plus_15'
        END
        AND o.created_at::date = CURRENT_DATE
    );

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Lembrete de Pagamento: ' || public.enrollment_fee_description(ef.fee_type),
    'O pagamento de ' || public.enrollment_fee_description(ef.fee_type) || ' do educando ' || s.full_name || ' vence em 5 dias.',
    '/pagamentos', 'pagamento', ef.school_id
  FROM public.enrollment_fees ef
  JOIN public.students s ON s.id = ef.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(ef.is_paid, false) = false AND ef.due_date = CURRENT_DATE + 5;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Pagamento Vence Hoje: ' || public.enrollment_fee_description(ef.fee_type),
    'O pagamento de ' || public.enrollment_fee_description(ef.fee_type) || ' do educando ' || s.full_name || ' vence hoje.',
    '/pagamentos', 'pagamento', ef.school_id
  FROM public.enrollment_fees ef
  JOIN public.students s ON s.id = ef.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(ef.is_paid, false) = false AND ef.due_date = CURRENT_DATE;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    CASE
      WHEN i.due_date = CURRENT_DATE + 5 THEN 'Acordo: prestação vence em 5 dias'
      WHEN i.due_date = CURRENT_DATE THEN 'Acordo: prestação vence hoje'
      WHEN i.due_date = CURRENT_DATE - 7 THEN 'Acordo: prestação em atraso (7 dias)'
      ELSE 'Acordo: prestação em atraso grave (15 dias)'
    END,
    'Prestação ' || i.installment_number || ' do acordo «' || a.title || '» ('
      || s.full_name || ') — ' || to_char(i.amount, 'FM999G999G999D00') || ' AOA.',
    '/financeiro/cobrancas',
    'pagamento',
    i.school_id
  FROM public.debt_agreement_installments i
  JOIN public.debt_agreements a ON a.id = i.agreement_id
  JOIN public.students s ON s.id = a.student_id
  JOIN public.profiles p ON p.id = COALESCE(a.parent_id, s.parent_id)
  WHERE COALESCE(i.is_paid, false) = false
    AND a.status = 'active'
    AND i.due_date IN (CURRENT_DATE + 5, CURRENT_DATE, CURRENT_DATE - 7, CURRENT_DATE - 15);

  INSERT INTO public.collection_message_outbox (school_id, student_id, parent_id, channel, template_key, payload)
  SELECT i.school_id, a.student_id, COALESCE(a.parent_id, s.parent_id), ch.channel,
    CASE
      WHEN i.due_date = CURRENT_DATE + 5 THEN 'debt_d_minus_5'
      WHEN i.due_date = CURRENT_DATE THEN 'debt_d0'
      WHEN i.due_date = CURRENT_DATE - 7 THEN 'debt_d_plus_7'
      ELSE 'debt_d_plus_15'
    END,
    jsonb_build_object(
      'student_name', s.full_name,
      'agreement_title', a.title,
      'installment_number', i.installment_number,
      'amount_due', i.amount,
      'due_date', i.due_date
    )
  FROM public.debt_agreement_installments i
  JOIN public.debt_agreements a ON a.id = i.agreement_id
  JOIN public.students s ON s.id = a.student_id
  CROSS JOIN (VALUES ('whatsapp'), ('email')) AS ch(channel)
  WHERE COALESCE(i.is_paid, false) = false
    AND a.status = 'active'
    AND COALESCE(a.parent_id, s.parent_id) IS NOT NULL
    AND i.due_date IN (CURRENT_DATE + 5, CURRENT_DATE, CURRENT_DATE - 7, CURRENT_DATE - 15)
    AND NOT EXISTS (
      SELECT 1 FROM public.collection_message_outbox o
      WHERE o.student_id = a.student_id
        AND o.channel = ch.channel
        AND o.template_key = CASE
          WHEN i.due_date = CURRENT_DATE + 5 THEN 'debt_d_minus_5'
          WHEN i.due_date = CURRENT_DATE THEN 'debt_d0'
          WHEN i.due_date = CURRENT_DATE - 7 THEN 'debt_d_plus_7'
          ELSE 'debt_d_plus_15'
        END
        AND o.payload->>'installment_number' = i.installment_number::text
        AND o.created_at::date = CURRENT_DATE
    );

  PERFORM public.apply_daily_interest_fees();
END;
$$;

-- Acordos de dívida → cobranças no ledger + alertas aos encarregados.

-- 1) Permitir source_module debt_agreement
ALTER TABLE public.billing_items DROP CONSTRAINT IF EXISTS billing_items_source_module_check;
ALTER TABLE public.billing_items
  ADD CONSTRAINT billing_items_source_module_check
  CHECK (source_module IN (
    'tuition', 'transport', 'extracurricular', 'store', 'enrollment', 'fee', 'meal', 'event', 'debt_agreement'
  ));

ALTER TABLE public.debt_agreement_installments
  ADD COLUMN IF NOT EXISTS billing_item_id uuid REFERENCES public.billing_items(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_debt_installments_billing_item
  ON public.debt_agreement_installments (billing_item_id)
  WHERE billing_item_id IS NOT NULL;

-- Pais podem ler prestações dos seus acordos
DROP POLICY IF EXISTS "Parents read own debt installments" ON public.debt_agreement_installments;
CREATE POLICY "Parents read own debt installments"
ON public.debt_agreement_installments FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.debt_agreements a
    WHERE a.id = agreement_id AND a.parent_id = auth.uid()
  )
);

-- 2) Criar cobrança no ledger a partir de uma prestação
CREATE OR REPLACE FUNCTION public.ensure_billing_item_for_debt_installment(_installment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_title text;
  v_desc text;
  v_item_id uuid;
  v_status text;
BEGIN
  SELECT i.*, a.title, a.parent_id, a.student_id AS agr_student, a.status AS agr_status
  INTO r
  FROM public.debt_agreement_installments i
  JOIN public.debt_agreements a ON a.id = i.agreement_id
  WHERE i.id = _installment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prestação não encontrada';
  END IF;

  IF r.billing_item_id IS NOT NULL THEN
    SELECT status INTO v_status FROM public.billing_items WHERE id = r.billing_item_id;
    IF v_status IN ('INVOICED', 'PAID') THEN
      RETURN r.billing_item_id;
    END IF;
    v_desc := COALESCE(r.title, 'Acordo') || ' · Prestação ' || r.installment_number;
    UPDATE public.billing_items SET
      description = v_desc,
      due_date = r.due_date,
      base_amount = GREATEST(0, r.amount),
      guardian_id = COALESCE(r.parent_id, guardian_id),
      status = CASE
        WHEN COALESCE(r.is_paid, false) THEN 'PAID'
        WHEN status IN ('INVOICED', 'PAID', 'CANCELLED') THEN status
        ELSE 'PENDING'
      END,
      paid_at = CASE WHEN COALESCE(r.is_paid, false) THEN COALESCE(paid_at, now()) ELSE paid_at END,
      updated_at = now()
    WHERE id = r.billing_item_id
      AND status NOT IN ('INVOICED');
    RETURN r.billing_item_id;
  END IF;

  v_desc := COALESCE(r.title, 'Acordo') || ' · Prestação ' || r.installment_number;
  v_status := CASE WHEN COALESCE(r.is_paid, false) THEN 'PAID' ELSE 'PENDING' END;

  INSERT INTO public.billing_items (
    school_id, student_id, guardian_id, source_module, source_reference_id,
    legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
    base_amount, discount_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
  ) VALUES (
    r.school_id,
    r.agr_student,
    r.parent_id,
    'debt_agreement',
    r.agreement_id,
    'debt_agreement_installments',
    r.id,
    v_desc,
    to_char(r.due_date, 'YYYY-MM'),
    r.due_date,
    GREATEST(0, r.amount),
    0,
    0,
    'ISE',
    'M11',
    v_status,
    CASE WHEN v_status = 'PAID' THEN COALESCE(r.paid_at, now()) ELSE NULL END
  )
  RETURNING id INTO v_item_id;

  UPDATE public.debt_agreement_installments
  SET billing_item_id = v_item_id
  WHERE id = r.id;

  RETURN v_item_id;
END;
$$;

-- 3) RPC: criar acordo + prestações + cobranças + notificação
CREATE OR REPLACE FUNCTION public.create_debt_agreement_with_charges(
  p_school_id uuid,
  p_student_id uuid,
  p_title text,
  p_total_amount numeric,
  p_installment_count integer,
  p_first_due date,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent uuid;
  v_count int;
  v_total numeric;
  v_agreement_id uuid;
  v_base numeric;
  v_sum numeric := 0;
  v_amount numeric;
  v_due date;
  v_inst_id uuid;
  i int;
  v_title text;
BEGIN
  IF NOT public.auth_can_manage_school_payments()
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;

  IF public.get_my_school() IS DISTINCT FROM p_school_id
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão nesta escola';
  END IF;

  v_count := GREATEST(2, COALESCE(p_installment_count, 2));
  v_total := ROUND(COALESCE(p_total_amount, 0), 2);
  IF v_total <= 0 THEN RAISE EXCEPTION 'Valor inválido'; END IF;
  IF p_student_id IS NULL OR p_first_due IS NULL THEN RAISE EXCEPTION 'Dados incompletos'; END IF;

  SELECT parent_id INTO v_parent
  FROM public.students
  WHERE id = p_student_id AND school_id = p_school_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Aluno não encontrado'; END IF;

  v_title := NULLIF(trim(COALESCE(p_title, '')), '');
  IF v_title IS NULL THEN v_title := 'Acordo de dívida'; END IF;

  INSERT INTO public.debt_agreements (
    school_id, student_id, parent_id, title, total_amount, installment_count, status, notes, created_by
  ) VALUES (
    p_school_id, p_student_id, v_parent, v_title, v_total, v_count, 'active', p_notes, auth.uid()
  )
  RETURNING id INTO v_agreement_id;

  v_base := FLOOR((v_total / v_count) * 100) / 100;

  FOR i IN 1..v_count LOOP
    v_due := (p_first_due + ((i - 1) || ' months')::interval)::date;
    IF i = v_count THEN
      v_amount := ROUND(v_total - v_sum, 2);
    ELSE
      v_amount := v_base;
      v_sum := v_sum + v_amount;
    END IF;

    INSERT INTO public.debt_agreement_installments (
      agreement_id, school_id, installment_number, amount, due_date
    ) VALUES (
      v_agreement_id, p_school_id, i, v_amount, v_due
    )
    RETURNING id INTO v_inst_id;

    PERFORM public.ensure_billing_item_for_debt_installment(v_inst_id);
  END LOOP;

  -- Alerta imediato ao encarregado
  IF v_parent IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
    VALUES (
      v_parent,
      'Novo acordo de dívida',
      'Foi criado um acordo de ' || v_count || ' prestações (total '
        || to_char(v_total, 'FM999G999G999D00') || ' AOA) para o seu educando. Consulte as cobranças.',
      '/financeiro/cobrancas',
      'pagamento',
      p_school_id
    );

    INSERT INTO public.collection_message_outbox (school_id, student_id, parent_id, channel, template_key, payload)
    SELECT p_school_id, p_student_id, v_parent, ch.channel, 'debt_agreement_created',
      jsonb_build_object(
        'title', v_title,
        'total_amount', v_total,
        'installment_count', v_count,
        'first_due', p_first_due
      )
    FROM (VALUES ('email'), ('whatsapp')) AS ch(channel);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'agreement_id', v_agreement_id,
    'installment_count', v_count,
    'notified', v_parent IS NOT NULL
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_debt_agreement_with_charges(uuid, uuid, text, numeric, integer, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_billing_item_for_debt_installment(uuid) TO authenticated;

-- 4) Sync prestação → billing_item
CREATE OR REPLACE FUNCTION public.trg_debt_installment_sync_billing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.billing_item_id IS NOT NULL THEN
      UPDATE public.billing_items
      SET status = 'CANCELLED', updated_at = now()
      WHERE id = OLD.billing_item_id AND status = 'PENDING';
    ELSE
      UPDATE public.billing_items
      SET status = 'CANCELLED', updated_at = now()
      WHERE legacy_fee_table = 'debt_agreement_installments'
        AND legacy_fee_id = OLD.id
        AND status = 'PENDING';
    END IF;
    RETURN OLD;
  END IF;

  PERFORM public.ensure_billing_item_for_debt_installment(NEW.id);

  IF COALESCE(NEW.is_paid, false) AND NEW.billing_item_id IS NOT NULL THEN
    UPDATE public.billing_items
    SET status = 'PAID', paid_at = COALESCE(NEW.paid_at, paid_at, now()), updated_at = now()
    WHERE id = NEW.billing_item_id AND status IN ('PENDING', 'INVOICED');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_debt_installment_sync_billing ON public.debt_agreement_installments;
CREATE TRIGGER trg_debt_installment_sync_billing
AFTER INSERT OR UPDATE OR DELETE ON public.debt_agreement_installments
FOR EACH ROW EXECUTE FUNCTION public.trg_debt_installment_sync_billing();

-- 5) Quando cobrança é paga no ledger → marcar prestação
CREATE OR REPLACE FUNCTION public.sync_debt_installment_paid_from_billing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.source_module = 'debt_agreement'
     AND NEW.legacy_fee_table = 'debt_agreement_installments'
     AND NEW.legacy_fee_id IS NOT NULL
     AND NEW.status = 'PAID'
     AND (OLD.status IS DISTINCT FROM 'PAID') THEN
    UPDATE public.debt_agreement_installments
    SET is_paid = true,
        paid_at = COALESCE(NEW.paid_at, now()),
        billing_item_id = COALESCE(billing_item_id, NEW.id)
    WHERE id = NEW.legacy_fee_id
      AND COALESCE(is_paid, false) = false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_debt_paid_from_billing ON public.billing_items;
CREATE TRIGGER trg_sync_debt_paid_from_billing
AFTER UPDATE OF status ON public.billing_items
FOR EACH ROW EXECUTE FUNCTION public.sync_debt_installment_paid_from_billing();

-- 6) Régua diária: lembretes de prestações de acordo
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
  SELECT p.id, 'Lembrete de Pagamento: ' || ef.fee_type,
    'O pagamento de ' || ef.fee_type || ' do educando ' || s.full_name || ' vence em 5 dias.',
    '/pagamentos', 'pagamento', ef.school_id
  FROM public.enrollment_fees ef
  JOIN public.students s ON s.id = ef.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(ef.is_paid, false) = false AND ef.due_date = CURRENT_DATE + 5;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id, 'Pagamento Vence Hoje: ' || ef.fee_type,
    'O pagamento de ' || ef.fee_type || ' do educando ' || s.full_name || ' vence hoje.',
    '/pagamentos', 'pagamento', ef.school_id
  FROM public.enrollment_fees ef
  JOIN public.students s ON s.id = ef.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(ef.is_paid, false) = false AND ef.due_date = CURRENT_DATE;

  -- Prestações de acordos de dívida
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

-- 7) Backfill: prestações existentes → billing_items
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT i.id
    FROM public.debt_agreement_installments i
    JOIN public.debt_agreements a ON a.id = i.agreement_id
    WHERE i.billing_item_id IS NULL
      AND a.status IN ('active', 'draft', 'defaulted')
  LOOP
    PERFORM public.ensure_billing_item_for_debt_installment(r.id);
  END LOOP;
END $$;

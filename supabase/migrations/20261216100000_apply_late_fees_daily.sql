-- Multas por atraso: aplicar todos os dias (não só dia 11) e no job de lembretes.
-- Idempotente: apply_monthly_late_fees só afecta propinas com late_fee_applied_at IS NULL.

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

  -- Multa (uma vez por propina vencida) + juros diários
  PERFORM public.apply_monthly_late_fees();
  PERFORM public.apply_daily_interest_fees();
END;
$$;

COMMENT ON FUNCTION public.apply_monthly_late_fees() IS
  'Aplica multa (fixo/%) a propinas vencidas não pagas, uma vez por cobrança. Pode ser chamada diariamente; idempotente via late_fee_applied_at.';

COMMENT ON FUNCTION public.process_daily_payment_reminders() IS
  'Lembretes D-5/D0/D+7/D+15 e aplicação diária de multas/juros sobre propinas em atraso.';

-- Cron diário às 03:15 (além do job mensal do dia 11) para propinas que vencem noutros dias
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      PERFORM cron.unschedule('apply-late-fees-daily');
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
    PERFORM cron.schedule(
      'apply-late-fees-daily',
      '15 3 * * *',
      $cron$ SELECT public.apply_monthly_late_fees(); $cron$
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron late-fees daily schedule skipped: %', SQLERRM;
END $$;

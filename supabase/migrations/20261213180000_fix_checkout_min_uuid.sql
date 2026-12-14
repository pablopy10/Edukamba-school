-- Postgres has no min(uuid). checkout_billing_items used MIN(school_id/guardian_id/student_id).

CREATE OR REPLACE FUNCTION public.checkout_billing_items(
  p_item_ids uuid[],
  p_mode text DEFAULT 'FR',
  p_tenders jsonb DEFAULT '[]'::jsonb,
  p_pos_terminal_id uuid DEFAULT NULL,
  p_cash_session_id uuid DEFAULT NULL,
  p_payment_method text DEFAULT 'Numerário'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode text := upper(trim(COALESCE(p_mode, 'FR')));
  v_school uuid;
  v_guardian uuid;
  v_student uuid;
  v_total numeric := 0;
  v_payment_id uuid;
  v_count int;
  r record;
  t jsonb;
  v_tender_sum numeric := 0;
BEGIN
  IF v_mode NOT IN ('FR', 'FT') THEN
    RAISE EXCEPTION 'mode inválido: use FR ou FT';
  END IF;
  IF p_item_ids IS NULL OR array_length(p_item_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Nenhum billing_item seleccionado';
  END IF;

  SELECT COUNT(*)
  INTO v_count
  FROM public.billing_items
  WHERE id = ANY(p_item_ids)
    AND status = 'PENDING';

  IF v_count IS DISTINCT FROM array_length(p_item_ids, 1) THEN
    RAISE EXCEPTION 'Um ou mais itens não estão PENDING ou não existem';
  END IF;

  IF (SELECT COUNT(DISTINCT school_id) FROM public.billing_items WHERE id = ANY(p_item_ids)) > 1 THEN
    RAISE EXCEPTION 'Itens de escolas diferentes';
  END IF;

  SELECT school_id, guardian_id, student_id
  INTO v_school, v_guardian, v_student
  FROM public.billing_items
  WHERE id = ANY(p_item_ids)
  LIMIT 1;

  IF public.get_my_school() IS DISTINCT FROM v_school
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;

  SELECT COALESCE(SUM(total_amount), 0) INTO v_total
  FROM public.billing_items WHERE id = ANY(p_item_ids);

  IF v_mode = 'FR' THEN
    IF p_tenders IS NULL OR jsonb_typeof(p_tenders) <> 'array' OR jsonb_array_length(p_tenders) = 0 THEN
      p_tenders := jsonb_build_array(jsonb_build_object('method', 'numerario', 'amount', v_total));
    END IF;
    SELECT COALESCE(SUM((x->>'amount')::numeric), 0) INTO v_tender_sum
    FROM jsonb_array_elements(p_tenders) x;
    IF abs(v_tender_sum - v_total) > 0.05 THEN
      RAISE EXCEPTION 'Totais não batem: itens % vs tenders %', v_total, v_tender_sum;
    END IF;
  END IF;

  INSERT INTO public.payments (
    school_id, amount_paid, method, payment_date, status,
    submitted_by, student_id, is_pos_checkout, pos_terminal_id, cash_session_id
  ) VALUES (
    v_school,
    v_total,
    COALESCE(NULLIF(trim(p_payment_method), ''), 'Numerário'),
    CURRENT_DATE,
    CASE WHEN v_mode = 'FR' THEN 'validado' ELSE 'pendente' END,
    auth.uid(),
    v_student,
    true,
    p_pos_terminal_id,
    p_cash_session_id
  )
  RETURNING id INTO v_payment_id;

  FOR r IN SELECT id, total_amount FROM public.billing_items WHERE id = ANY(p_item_ids)
  LOOP
    INSERT INTO public.payment_billing_items (payment_id, billing_item_id, school_id, amount)
    VALUES (v_payment_id, r.id, v_school, r.total_amount);
  END LOOP;

  IF v_mode = 'FR' THEN
    FOR t IN SELECT * FROM jsonb_array_elements(p_tenders)
    LOOP
      INSERT INTO public.payment_tenders (payment_id, school_id, method, amount)
      VALUES (
        v_payment_id,
        v_school,
        COALESCE(NULLIF(trim(t->>'method'), ''), 'numerario'),
        (t->>'amount')::numeric
      );
    END LOOP;
  END IF;

  UPDATE public.billing_items
  SET status = 'INVOICED', updated_at = now()
  WHERE id = ANY(p_item_ids);

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment_id,
    'school_id', v_school,
    'guardian_id', v_guardian,
    'student_id', v_student,
    'gross_total', v_total,
    'mode', v_mode,
    'item_ids', to_jsonb(p_item_ids),
    'lines', (
      SELECT jsonb_agg(jsonb_build_object(
        'billing_item_id', bi.id,
        'description', bi.description,
        'amount', bi.total_amount,
        'tax_code', bi.tax_code,
        'tax_exemption_reason', bi.tax_exemption_reason,
        'student_id', bi.student_id,
        'source_module', bi.source_module
      ) ORDER BY bi.due_date, bi.description)
      FROM public.billing_items bi WHERE bi.id = ANY(p_item_ids)
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.checkout_billing_items(uuid[], text, jsonb, uuid, uuid, text)
  TO authenticated;

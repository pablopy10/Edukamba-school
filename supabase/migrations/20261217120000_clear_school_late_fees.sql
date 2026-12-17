-- Remover multas já aplicadas (por escola e âmbito), sem apagar a cobrança base.
-- Usado em Definições → «Remover multas» e alinhado com late_fee_scopes.

CREATE OR REPLACE FUNCTION public.clear_school_late_fees(_scopes jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id uuid;
  v_scopes jsonb;
  v_total integer := 0;
  v_n integer;
BEGIN
  IF NOT (
    public.auth_can_manage_school_payments()
    OR COALESCE(public.get_auth_role(), 'STUDENT'::public.user_role) = 'SUPER_ADMIN'::public.user_role
  ) THEN
    RAISE EXCEPTION 'Sem permissão para remover multas';
  END IF;

  v_school_id := public.get_my_school();
  IF v_school_id IS NULL THEN
    SELECT support_context_school_id INTO v_school_id
    FROM public.profiles
    WHERE id = auth.uid();
  END IF;
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'Escola não identificada';
  END IF;

  v_scopes := COALESCE(
    _scopes,
    (SELECT settings->'late_fee_scopes' FROM public.schools WHERE id = v_school_id),
    '{"tuition":true}'::jsonb
  );

  IF COALESCE((v_scopes->>'tuition')::boolean, false) THEN
    WITH updated AS (
      UPDATE public.student_fees sf
      SET late_fee_amount = 0, late_fee_applied_at = NULL
      FROM public.students s
      WHERE sf.student_id = s.id
        AND s.school_id = v_school_id
        AND COALESCE(sf.is_paid, false) = false
        AND COALESCE(sf.late_fee_amount, 0) > 0
      RETURNING sf.id
    )
    SELECT count(*) INTO v_n FROM updated;
    v_total := v_total + COALESCE(v_n, 0);
  END IF;

  IF COALESCE((v_scopes->>'activity')::boolean, false) THEN
    WITH updated AS (
      UPDATE public.activity_fees af
      SET late_fee_amount = 0, late_fee_applied_at = NULL
      WHERE af.school_id = v_school_id
        AND COALESCE(af.is_paid, false) = false
        AND COALESCE(af.late_fee_amount, 0) > 0
      RETURNING af.id
    )
    SELECT count(*) INTO v_n FROM updated;
    v_total := v_total + COALESCE(v_n, 0);
  END IF;

  IF COALESCE((v_scopes->>'transport')::boolean, false) THEN
    WITH updated AS (
      UPDATE public.transport_fees tf
      SET late_fee_amount = 0, late_fee_applied_at = NULL
      WHERE tf.school_id = v_school_id
        AND COALESCE(tf.is_paid, false) = false
        AND COALESCE(tf.late_fee_amount, 0) > 0
      RETURNING tf.id
    )
    SELECT count(*) INTO v_n FROM updated;
    v_total := v_total + COALESCE(v_n, 0);
  END IF;

  IF COALESCE((v_scopes->>'meal')::boolean, false) THEN
    WITH updated AS (
      UPDATE public.meal_fees mf
      SET late_fee_amount = 0, late_fee_applied_at = NULL
      WHERE mf.school_id = v_school_id
        AND COALESCE(mf.is_paid, false) = false
        AND COALESCE(mf.late_fee_amount, 0) > 0
      RETURNING mf.id
    )
    SELECT count(*) INTO v_n FROM updated;
    v_total := v_total + COALESCE(v_n, 0);
  END IF;

  IF COALESCE((v_scopes->>'event')::boolean, false) THEN
    WITH updated AS (
      UPDATE public.event_fees ef
      SET late_fee_amount = 0, late_fee_applied_at = NULL
      WHERE ef.school_id = v_school_id
        AND COALESCE(ef.is_paid, false) = false
        AND COALESCE(ef.late_fee_amount, 0) > 0
      RETURNING ef.id
    )
    SELECT count(*) INTO v_n FROM updated;
    v_total := v_total + COALESCE(v_n, 0);
  END IF;

  RETURN jsonb_build_object(
    'school_id', v_school_id,
    'fees_cleared', v_total,
    'scopes', v_scopes,
    'run_at', now()
  );
END;
$$;

COMMENT ON FUNCTION public.clear_school_late_fees(jsonb) IS
  'Remove late_fee_amount / late_fee_applied_at das cobranças não pagas da escola actual, nos âmbitos indicados (ou late_fee_scopes das settings).';

REVOKE ALL ON FUNCTION public.clear_school_late_fees(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clear_school_late_fees(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_school_late_fees(jsonb) TO service_role;

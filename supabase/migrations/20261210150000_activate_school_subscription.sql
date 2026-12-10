-- Activação de subscrição: sair do trial, aceitar termos, cobrar alunos × ciclo.

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS subscription_terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS subscription_terms_accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.schools.subscription_terms_accepted_at IS
  'Momento em que a escola aceitou os Termos & Condições ao activar a subscrição.';
COMMENT ON COLUMN public.schools.subscription_terms_accepted_by IS
  'Utilizador que aceitou os Termos & Condições na activação da subscrição.';

CREATE OR REPLACE FUNCTION public.activate_school_subscription(
  _school_id uuid,
  _billing_cycle text,
  _licensed_students integer,
  _terms_accepted boolean
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _cycle text;
  _price numeric;
  _total numeric;
  _now date := CURRENT_DATE;
  _year int := EXTRACT(YEAR FROM CURRENT_DATE)::int;
  _month int := EXTRACT(MONTH FROM CURRENT_DATE)::int;
  _cycle_key text;
  _suffix text;
  _num text;
  _issue date := _now;
  _due date := _now + INTERVAL '30 days';
  _sub_id uuid;
  _status text;
  _desc text;
  _invoice_count integer := 0;
BEGIN
  IF _school_id IS NULL OR _school_id <> public.get_my_school() THEN
    RAISE EXCEPTION 'Escola inválida';
  END IF;

  IF NOT public.auth_is_school_admin() THEN
    RAISE EXCEPTION 'Sem permissão para activar a subscrição';
  END IF;

  IF COALESCE(_terms_accepted, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'É necessário aceitar os Termos & Condições';
  END IF;

  IF _licensed_students IS NULL OR _licensed_students < 1 THEN
    RAISE EXCEPTION 'Indique um número de alunos válido (mínimo 1)';
  END IF;

  _cycle := upper(trim(COALESCE(_billing_cycle, '')));
  IF _cycle NOT IN ('ANNUAL', 'SEMESTRAL') THEN
    RAISE EXCEPTION 'Ciclo de pagamento inválido';
  END IF;

  SELECT subscription_status INTO _status
  FROM public.schools
  WHERE id = _school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Escola não encontrada';
  END IF;

  IF lower(trim(COALESCE(_status, ''))) = 'active' THEN
    RAISE EXCEPTION 'A subscrição já está activa';
  END IF;

  _price := CASE WHEN _cycle = 'SEMESTRAL' THEN 1200 ELSE 1000 END;
  _total := _price * _licensed_students;
  _suffix := substr(_school_id::text, 1, 4);

  IF _cycle = 'ANNUAL' THEN
    _cycle_key := _year::text || '-A';
    _num := 'INV-' || _year::text || '-' || _suffix || '-A';
    _desc := 'Subscrição anual Edukamba ' || _year::text
      || ' (' || _licensed_students || ' alunos × ' || _price::text || ' Kz)';
  ELSE
    IF _month <= 6 THEN
      _cycle_key := _year::text || '-S1';
      _num := 'INV-' || _year::text || '-' || _suffix || '-S1';
      _desc := 'Subscrição semestral Edukamba ' || _year::text || ' - S1'
        || ' (' || _licensed_students || ' alunos × ' || _price::text || ' Kz)';
    ELSE
      _cycle_key := _year::text || '-S2';
      _num := 'INV-' || _year::text || '-' || _suffix || '-S2';
      _desc := 'Subscrição semestral Edukamba ' || _year::text || ' - S2'
        || ' (' || _licensed_students || ' alunos × ' || _price::text || ' Kz)';
    END IF;
  END IF;

  UPDATE public.schools
  SET
    subscription_status = 'active',
    subscription_cancelled_at = NULL,
    subscription_terms_accepted_at = now(),
    subscription_terms_accepted_by = auth.uid()
  WHERE id = _school_id;

  SELECT id INTO _sub_id
  FROM public.saas_subscriptions
  WHERE school_id = _school_id
  LIMIT 1;

  IF _sub_id IS NULL THEN
    INSERT INTO public.saas_subscriptions (
      school_id,
      plan_type,
      billing_cycle,
      price_per_student,
      licensed_students,
      status,
      last_billing_date,
      next_billing_date,
      last_generated_cycle_key
    ) VALUES (
      _school_id,
      'Enterprise',
      _cycle,
      _price,
      _licensed_students,
      'ACTIVE',
      _now,
      CASE
        WHEN _cycle = 'ANNUAL' THEN (_now + INTERVAL '1 year')::date
        ELSE (_now + INTERVAL '6 months')::date
      END,
      _cycle_key
    )
    RETURNING id INTO _sub_id;
  ELSE
    UPDATE public.saas_subscriptions
    SET
      billing_cycle = _cycle,
      price_per_student = _price,
      licensed_students = _licensed_students,
      status = 'ACTIVE',
      last_billing_date = _now,
      next_billing_date = CASE
        WHEN _cycle = 'ANNUAL' THEN (_now + INTERVAL '1 year')::date
        ELSE (_now + INTERVAL '6 months')::date
      END,
      last_generated_cycle_key = _cycle_key
    WHERE id = _sub_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.school_invoices
    WHERE school_id = _school_id AND cycle_key = _cycle_key
  ) THEN
    INSERT INTO public.school_invoices (
      school_id, invoice_number, amount, currency,
      issue_date, due_date, status, description, cycle_key
    ) VALUES (
      _school_id, _num, _total, 'AOA',
      _issue, _due, 'pending', _desc, _cycle_key
    );
    _invoice_count := 1;
  END IF;

  RETURN _invoice_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.activate_school_subscription(uuid, text, integer, boolean) TO authenticated;

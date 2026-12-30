-- Encerrar filial escolar: closed_at bloqueia o acesso e conserva os dados.

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE INDEX IF NOT EXISTS schools_closed_at_idx
  ON public.schools (closed_at)
  WHERE closed_at IS NOT NULL;

COMMENT ON COLUMN public.schools.closed_at IS
  'Quando preenchido, a filial escolar deixa de usar o Edukamba. Os dados ficam guardados.';

CREATE OR REPLACE FUNCTION public.school_is_open(_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.schools s
    WHERE s.id = _school_id
      AND s.closed_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.get_my_school()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p.role = 'SUPER_ADMIN'::public.user_role
     AND p.support_context_school_id IS NOT NULL
      THEN p.support_context_school_id
    WHEN p.active_school_id IS NOT NULL
     AND public.school_is_open(p.active_school_id)
     AND EXISTS (
       SELECT 1 FROM public.school_memberships m
       WHERE m.profile_id = p.id AND m.school_id = p.active_school_id
     )
      THEN p.active_school_id
    WHEN p.school_id IS NOT NULL
     AND public.school_is_open(p.school_id)
      THEN p.school_id
    ELSE (
      SELECT m.school_id
      FROM public.school_memberships m
      JOIN public.schools s ON s.id = m.school_id
      LEFT JOIN public.school_groups g ON g.id = s.group_id
      WHERE m.profile_id = p.id
        AND s.closed_at IS NULL
      ORDER BY COALESCE(g.hq_school_id = s.id, false) DESC, s.name
      LIMIT 1
    )
  END
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND COALESCE(p.is_active, true) = true;
$$;

CREATE OR REPLACE FUNCTION public.get_my_closed_filial()
RETURNS TABLE (
  school_id uuid,
  school_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.name
  FROM public.profiles p
  JOIN public.schools s ON s.id = p.school_id
  WHERE p.id = auth.uid()
    AND COALESCE(p.is_active, true) = true
    AND public.get_my_school() IS NULL
    AND s.closed_at IS NOT NULL
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.school_is_open(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_closed_filial() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_school_active(_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.schools s
    LEFT JOIN public.school_groups g ON g.id = s.group_id
    WHERE s.id = _school_id
      AND s.closed_at IS NULL
      AND (
        COALESCE(g.subscription_status, s.subscription_status) = 'active'
        OR (
          COALESCE(g.subscription_status, s.subscription_status) = 'trialing'
          AND COALESCE(g.trial_ends_at, s.trial_ends_at) > now()
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.list_my_campuses()
RETURNS TABLE (
  school_id uuid,
  school_name text,
  address text,
  is_hq boolean,
  is_active_campus boolean,
  group_id uuid,
  group_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.id,
    s.name,
    s.address,
    COALESCE(g.hq_school_id = s.id, true),
    s.id = public.get_my_school(),
    s.group_id,
    g.name
  FROM public.school_memberships m
  JOIN public.schools s ON s.id = m.school_id
  LEFT JOIN public.school_groups g ON g.id = s.group_id
  WHERE m.profile_id = auth.uid()
    AND s.closed_at IS NULL
  ORDER BY COALESCE(g.hq_school_id = s.id, true) DESC, s.name;
$$;

CREATE OR REPLACE FUNCTION public.set_active_campus(_school_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF _school_id IS NULL THEN
    RAISE EXCEPTION 'Filial escolar inválida';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.profile_id = _uid AND m.school_id = _school_id
  ) THEN
    RAISE EXCEPTION 'Sem acesso a esta filial escolar';
  END IF;
  IF NOT public.school_is_open(_school_id) THEN
    RAISE EXCEPTION 'Esta filial escolar já não usa o Edukamba';
  END IF;

  UPDATE public.profiles
  SET active_school_id = _school_id
  WHERE id = _uid;

  RETURN _school_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_filial_school(_school_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _current uuid;
  _school public.schools%ROWTYPE;
  _group public.school_groups%ROWTYPE;
  _hq uuid;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.auth_is_group_admin() THEN
    RAISE EXCEPTION 'Apenas o administrador do grupo pode remover filiais escolares';
  END IF;
  IF _school_id IS NULL THEN
    RAISE EXCEPTION 'Filial escolar inválida';
  END IF;

  SELECT * INTO _school FROM public.schools WHERE id = _school_id;
  IF _school.id IS NULL THEN
    RAISE EXCEPTION 'Filial escolar inválida';
  END IF;
  IF _school.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Esta filial escolar já foi removida';
  END IF;

  _current := public.get_my_school();
  IF _current IS NULL OR _school.group_id IS NULL THEN
    RAISE EXCEPTION 'Sem acesso a esta filial escolar';
  END IF;
  IF _school.group_id IS DISTINCT FROM (SELECT s.group_id FROM public.schools s WHERE s.id = _current) THEN
    RAISE EXCEPTION 'Sem acesso a esta filial escolar';
  END IF;

  SELECT * INTO _group FROM public.school_groups WHERE id = _school.group_id;
  _hq := COALESCE(_group.hq_school_id, _current);
  IF _school.id = _hq THEN
    RAISE EXCEPTION 'A sede do grupo não pode ser removida';
  END IF;

  UPDATE public.schools
  SET closed_at = now()
  WHERE id = _school.id;

  UPDATE public.profiles p
  SET active_school_id = _hq
  WHERE p.active_school_id = _school.id
    AND EXISTS (
      SELECT 1 FROM public.school_memberships m
      WHERE m.profile_id = p.id AND m.school_id = _hq
    );

  UPDATE public.profiles
  SET active_school_id = NULL
  WHERE active_school_id = _school.id;

  RETURN _school.id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.close_filial_school(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.generate_school_invoices(_school_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sub RECORD;
  _student_count INTEGER;
  _price NUMERIC;
  _total NUMERIC;
  _now DATE := CURRENT_DATE;
  _year INT := EXTRACT(YEAR FROM CURRENT_DATE)::int;
  _semester INT;
  _cycle_key TEXT;
  _invoice_count INTEGER := 0;
  _i INT;
  _issue DATE;
  _due DATE;
  _num TEXT;
  _suffix TEXT;
  _bill_school UUID;
  _group_id UUID;
BEGIN
  _bill_school := COALESCE(public.school_billing_hq_id(_school_id), _school_id);
  SELECT group_id INTO _group_id FROM public.schools WHERE id = _bill_school;

  SELECT * INTO _sub
  FROM public.saas_subscriptions
  WHERE (_group_id IS NOT NULL AND group_id = _group_id)
     OR school_id = _bill_school
  ORDER BY CASE WHEN group_id = _group_id THEN 0 ELSE 1 END
  LIMIT 1;

  IF _sub IS NULL OR COALESCE(_sub.status, 'ACTIVE') <> 'ACTIVE' THEN
    RETURN 0;
  END IF;

  IF _sub.licensed_students IS NOT NULL AND _sub.licensed_students >= 1 THEN
    _student_count := _sub.licensed_students;
  ELSE
    SELECT COUNT(*) INTO _student_count
    FROM public.students st
    JOIN public.schools s ON s.id = st.school_id
    WHERE s.closed_at IS NULL
      AND (
        (_group_id IS NOT NULL AND s.group_id = _group_id)
        OR st.school_id = _bill_school
      );
    IF _student_count = 0 THEN _student_count := 1; END IF;
  END IF;

  IF COALESCE(_sub.billing_cycle, 'ANNUAL') = 'ANNUAL' THEN
    _price := COALESCE(NULLIF(_sub.price_per_student, 0), 1000);
    _total := _price * _student_count;
    _cycle_key := _year::text || '-A';
    IF _sub.last_generated_cycle_key = _cycle_key THEN RETURN 0; END IF;

    _suffix := substr(_bill_school::text, 1, 4);
    _num := 'INV-' || _year::text || '-' || _suffix || '-A';
    _issue := make_date(_year, 1, 10);
    _due := _issue + INTERVAL '30 days';

    IF NOT EXISTS (
      SELECT 1 FROM public.school_invoices
      WHERE school_id = _bill_school AND cycle_key = _cycle_key
    ) THEN
      INSERT INTO public.school_invoices (
        school_id, invoice_number, amount, currency,
        issue_date, due_date, status, description, cycle_key
      ) VALUES (
        _bill_school, _num, _total, 'AOA',
        _issue, _due, 'pending',
        'Subscrição anual Edukamba ' || _year::text || ' (' || _student_count || ' alunos × ' || _price::text || ' Kz)',
        _cycle_key
      );
      _invoice_count := 1;
    END IF;

    UPDATE public.saas_subscriptions SET last_generated_cycle_key = _cycle_key WHERE id = _sub.id;
  ELSE
    _price := COALESCE(NULLIF(_sub.price_per_student, 0), 1200);
    _total := _price * _student_count;
    FOR _i IN 1..2 LOOP
      _semester := _i;
      _cycle_key := _year::text || '-S' || _semester::text;
      IF _sub.last_generated_cycle_key = _cycle_key THEN CONTINUE; END IF;

      _suffix := substr(_bill_school::text, 1, 4);
      _num := 'INV-' || _year::text || '-' || _suffix || '-S' || _semester::text;
      _issue := CASE WHEN _semester = 1 THEN make_date(_year, 1, 10) ELSE make_date(_year, 7, 10) END;
      _due := _issue + INTERVAL '30 days';

      IF NOT EXISTS (
        SELECT 1 FROM public.school_invoices
        WHERE school_id = _bill_school AND cycle_key = _cycle_key
      ) THEN
        INSERT INTO public.school_invoices (
          school_id, invoice_number, amount, currency,
          issue_date, due_date, status, description, cycle_key
        ) VALUES (
          _bill_school, _num, _total, 'AOA',
          _issue, _due, 'pending',
          'Subscrição semestral Edukamba ' || _year::text || ' - S' || _semester::text
            || ' (' || _student_count || ' alunos × ' || _price::text || ' Kz)',
          _cycle_key
        );
        _invoice_count := _invoice_count + 1;
      END IF;
    END LOOP;

    UPDATE public.saas_subscriptions SET last_generated_cycle_key = _year::text || '-S2' WHERE id = _sub.id;
  END IF;

  RETURN _invoice_count;
END;
$$;

DROP FUNCTION IF EXISTS public.platform_saas_list_schools_with_counts();
CREATE OR REPLACE FUNCTION public.platform_saas_list_schools_with_counts()
RETURNS TABLE (
  school_id uuid,
  school_name text,
  subscription_status text,
  nif text,
  address text,
  created_at timestamptz,
  saas_contract_number text,
  saas_billing_email text,
  monthly_recurring_amount numeric,
  usage_brevo_emails_sent_mt integer,
  usage_proof_storage_bytes_estimate bigint,
  student_count bigint,
  staff_count bigint,
  usa_faturacao_externa boolean,
  vendus_configured boolean,
  group_id uuid,
  group_name text,
  is_hq boolean,
  group_student_count bigint,
  closed_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.auth_is_platform_super_admin() THEN
    RAISE EXCEPTION 'Acesso reservado a SUPER_ADMIN';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.name,
    COALESCE(g.subscription_status, s.subscription_status, ''),
    s.nif,
    s.address,
    s.created_at,
    COALESCE(g.saas_contract_number, s.saas_contract_number),
    COALESCE(g.saas_billing_email, s.saas_billing_email),
    CASE
      WHEN g.hq_school_id IS NULL OR g.hq_school_id = s.id
        THEN COALESCE(ss.monthly_recurring_amount, 0)::numeric
      ELSE 0::numeric
    END,
    COALESCE(s.usage_brevo_emails_sent_mt, 0),
    COALESCE(s.usage_proof_storage_bytes_estimate, 0)::bigint,
    (SELECT count(*)::bigint FROM public.students st WHERE st.school_id = s.id),
    (SELECT count(*)::bigint FROM public.school_memberships m
      JOIN public.profiles p ON p.id = m.profile_id
     WHERE m.school_id = s.id
       AND m.role NOT IN ('STUDENT'::public.user_role, 'PARENT'::public.user_role)
       AND COALESCE(m.is_group_admin, false) = false
    ) + (
      SELECT count(*)::bigint FROM public.school_memberships m
      WHERE m.school_id = s.id AND m.is_group_admin = true
        AND s.id = COALESCE(g.hq_school_id, s.id)
    ),
    COALESCE(s.usa_faturacao_externa, false),
    (NULLIF(btrim(s.vendus_api_key), '') IS NOT NULL),
    s.group_id,
    g.name,
    COALESCE(g.hq_school_id = s.id, true),
    (
      SELECT count(*)::bigint
      FROM public.students st
      JOIN public.schools sx ON sx.id = st.school_id
      WHERE sx.group_id = s.group_id
        AND sx.closed_at IS NULL
    ),
    s.closed_at
  FROM public.schools s
  LEFT JOIN public.school_groups g ON g.id = s.group_id
  LEFT JOIN LATERAL (
    SELECT ss2.*
    FROM public.saas_subscriptions ss2
    WHERE ss2.group_id = s.group_id OR ss2.school_id = COALESCE(g.hq_school_id, s.id)
    ORDER BY CASE WHEN ss2.group_id = s.group_id THEN 0 ELSE 1 END
    LIMIT 1
  ) ss ON true
  ORDER BY COALESCE(g.name, s.name), COALESCE(g.hq_school_id = s.id, true) DESC, s.name;
END;
$$;

GRANT EXECUTE ON FUNCTION public.platform_saas_list_schools_with_counts() TO authenticated;

-- Multi-escolas: grupo (colégio) com campi isolados (cada campus = linha em schools).
-- Sessão: profiles.active_school_id + school_memberships. Não reutilizar support_context_school_id.

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.school_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  nif text,
  hq_school_id uuid REFERENCES public.schools(id) ON DELETE SET NULL,
  trial_started_at timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  subscription_status text NOT NULL DEFAULT 'trialing',
  subscription_cancelled_at timestamptz,
  subscription_terms_accepted_at timestamptz,
  subscription_terms_accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  saas_billing_email text,
  saas_contract_number text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.school_groups(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS schools_group_id_idx ON public.schools (group_id);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS active_school_id uuid REFERENCES public.schools(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS profiles_active_school_id_idx
  ON public.profiles (active_school_id)
  WHERE active_school_id IS NOT NULL;

COMMENT ON COLUMN public.profiles.active_school_id IS
  'Campus activo na sessão. get_my_school() usa este valor quando existe membership válida.';

CREATE TABLE IF NOT EXISTS public.school_memberships (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  role public.user_role NOT NULL,
  is_group_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, school_id)
);

CREATE INDEX IF NOT EXISTS school_memberships_school_id_idx
  ON public.school_memberships (school_id);

ALTER TABLE public.saas_subscriptions
  ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.school_groups(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS saas_subscriptions_group_id_uidx
  ON public.saas_subscriptions (group_id)
  WHERE group_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Backfill
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  r record;
  gid uuid;
BEGIN
  FOR r IN
    SELECT s.*
    FROM public.schools s
    WHERE s.group_id IS NULL
  LOOP
    INSERT INTO public.school_groups (
      name, nif, hq_school_id,
      trial_started_at, trial_ends_at, subscription_status,
      subscription_cancelled_at, subscription_terms_accepted_at, subscription_terms_accepted_by,
      saas_billing_email, saas_contract_number
    ) VALUES (
      r.name, r.nif, r.id,
      COALESCE(r.trial_started_at, now()),
      COALESCE(r.trial_ends_at, now() + interval '30 days'),
      COALESCE(r.subscription_status, 'trialing'),
      r.subscription_cancelled_at,
      r.subscription_terms_accepted_at,
      r.subscription_terms_accepted_by,
      r.saas_billing_email,
      r.saas_contract_number
    )
    RETURNING id INTO gid;

    UPDATE public.schools SET group_id = gid WHERE id = r.id;
  END LOOP;
END $$;

INSERT INTO public.school_memberships (profile_id, school_id, role, is_group_admin)
SELECT
  p.id,
  p.school_id,
  COALESCE(p.role, 'STUDENT'::public.user_role),
  COALESCE(p.role, 'STUDENT'::public.user_role) = 'ADMIN'::public.user_role
FROM public.profiles p
WHERE p.school_id IS NOT NULL
ON CONFLICT (profile_id, school_id) DO NOTHING;

UPDATE public.profiles
SET active_school_id = school_id
WHERE school_id IS NOT NULL
  AND active_school_id IS NULL;

UPDATE public.saas_subscriptions ss
SET group_id = s.group_id
FROM public.schools s
WHERE ss.school_id = s.id
  AND s.group_id IS NOT NULL
  AND ss.group_id IS NULL;

-- ---------------------------------------------------------------------------
-- RLS helpers / sessão
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.auth_has_school_membership(_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.school_memberships m
    WHERE m.profile_id = auth.uid()
      AND m.school_id = _school_id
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
     AND EXISTS (
       SELECT 1 FROM public.school_memberships m
       WHERE m.profile_id = p.id AND m.school_id = p.active_school_id
     )
      THEN p.active_school_id
    ELSE p.school_id
  END
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND COALESCE(p.is_active, true) = true;
$$;

CREATE OR REPLACE FUNCTION public.get_auth_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p.role = 'SUPER_ADMIN'::public.user_role
     AND p.support_context_school_id IS NOT NULL
      THEN 'ADMIN'::public.user_role
    ELSE COALESCE(
      (
        SELECT m.role
        FROM public.school_memberships m
        WHERE m.profile_id = p.id
          AND m.school_id = public.get_my_school()
      ),
      p.role,
      'STUDENT'::public.user_role
    )
  END
  FROM public.profiles p
  WHERE p.id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.auth_is_school_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_is_academic_staff();
$$;

CREATE OR REPLACE FUNCTION public.auth_is_group_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.school_memberships m
    JOIN public.schools s ON s.id = m.school_id
    WHERE m.profile_id = auth.uid()
      AND m.is_group_admin = true
      AND s.group_id = (
        SELECT s2.group_id FROM public.schools s2 WHERE s2.id = public.get_my_school()
      )
  )
  OR public.get_identity_role() = 'SUPER_ADMIN'::public.user_role
     AND public.get_my_school() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.school_billing_hq_id(_school_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(g.hq_school_id, _school_id)
  FROM public.schools s
  LEFT JOIN public.school_groups g ON g.id = s.group_id
  WHERE s.id = _school_id;
$$;

CREATE OR REPLACE FUNCTION public.get_my_billing_school_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.school_billing_hq_id(public.get_my_school());
$$;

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
      AND (
        COALESCE(g.subscription_status, s.subscription_status) = 'active'
        OR (
          COALESCE(g.subscription_status, s.subscription_status) = 'trialing'
          AND COALESCE(g.trial_ends_at, s.trial_ends_at) > now()
        )
      )
  );
$$;

-- Impede apontar active_school_id para um campus sem membership.
CREATE OR REPLACE FUNCTION public.tg_profiles_protect_active_school()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.active_school_id IS NOT NULL
     AND NEW.active_school_id IS DISTINCT FROM OLD.active_school_id THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.school_memberships m
      WHERE m.profile_id = NEW.id AND m.school_id = NEW.active_school_id
    ) AND NOT (
      NEW.role = 'SUPER_ADMIN'::public.user_role
    ) THEN
      RAISE EXCEPTION 'Sem acesso a este campus';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_protect_active_school ON public.profiles;
CREATE TRIGGER profiles_protect_active_school
BEFORE UPDATE OF active_school_id ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.tg_profiles_protect_active_school();

CREATE OR REPLACE FUNCTION public.tg_profile_default_active_school()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.school_id IS NOT NULL AND NEW.active_school_id IS NULL THEN
    NEW.active_school_id := NEW.school_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_default_active_school ON public.profiles;
CREATE TRIGGER profiles_default_active_school
BEFORE INSERT OR UPDATE OF school_id ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.tg_profile_default_active_school();

CREATE OR REPLACE FUNCTION public.tg_profile_ensure_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.school_id IS NOT NULL THEN
    INSERT INTO public.school_memberships (profile_id, school_id, role, is_group_admin)
    VALUES (
      NEW.id,
      NEW.school_id,
      COALESCE(NEW.role, 'STUDENT'::public.user_role),
      false
    )
    ON CONFLICT (profile_id, school_id) DO UPDATE
      SET role = EXCLUDED.role;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_ensure_membership ON public.profiles;
CREATE TRIGGER profiles_ensure_membership
AFTER INSERT OR UPDATE OF school_id, role ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.tg_profile_ensure_membership();

-- ---------------------------------------------------------------------------
-- RLS das novas tabelas
-- ---------------------------------------------------------------------------

ALTER TABLE public.school_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read own school group" ON public.school_groups;
CREATE POLICY "Members read own school group"
ON public.school_groups
FOR SELECT
TO authenticated
USING (
  id IN (
    SELECT s.group_id FROM public.schools s
    WHERE s.id = public.get_my_school()
  )
  OR public.auth_is_platform_super_admin()
);

DROP POLICY IF EXISTS "Users read own memberships" ON public.school_memberships;
CREATE POLICY "Users read own memberships"
ON public.school_memberships
FOR SELECT
TO authenticated
USING (
  profile_id = auth.uid()
  OR school_id = public.get_my_school()
  OR public.auth_is_platform_super_admin()
);

GRANT SELECT ON public.school_groups TO authenticated;
GRANT SELECT ON public.school_memberships TO authenticated;

-- ---------------------------------------------------------------------------
-- Sync trial/subscrição do grupo para todos os campi
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.tg_school_groups_sync_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.schools
  SET
    subscription_status = NEW.subscription_status,
    trial_started_at = NEW.trial_started_at,
    trial_ends_at = NEW.trial_ends_at,
    subscription_cancelled_at = NEW.subscription_cancelled_at,
    subscription_terms_accepted_at = NEW.subscription_terms_accepted_at,
    subscription_terms_accepted_by = NEW.subscription_terms_accepted_by
  WHERE group_id = NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS school_groups_sync_subscription ON public.school_groups;
CREATE TRIGGER school_groups_sync_subscription
AFTER UPDATE OF subscription_status, trial_started_at, trial_ends_at,
  subscription_cancelled_at, subscription_terms_accepted_at, subscription_terms_accepted_by
ON public.school_groups
FOR EACH ROW EXECUTE FUNCTION public.tg_school_groups_sync_subscription();

CREATE OR REPLACE FUNCTION public.tg_school_default_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Campi extra herdam o contrato do grupo; não criam segunda subscrição.
  IF NEW.group_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.saas_subscriptions ss WHERE ss.group_id = NEW.group_id
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.saas_subscriptions (school_id, group_id, plan_type, billing_cycle, status, price_per_student)
  VALUES (NEW.id, NEW.group_id, 'Enterprise', 'ANNUAL', 'ACTIVE', 1300)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- RPCs de campus
-- ---------------------------------------------------------------------------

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
  ORDER BY COALESCE(g.hq_school_id = s.id, true) DESC, s.name;
$$;

GRANT EXECUTE ON FUNCTION public.list_my_campuses() TO authenticated;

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
    RAISE EXCEPTION 'Campus inválido';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.profile_id = _uid AND m.school_id = _school_id
  ) THEN
    RAISE EXCEPTION 'Sem acesso a este campus';
  END IF;

  UPDATE public.profiles
  SET active_school_id = _school_id
  WHERE id = _uid;

  RETURN _school_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_active_campus(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_campus_school(
  _name text,
  _address text,
  _year_label text,
  _year_start date,
  _year_end date
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _current uuid;
  _group public.school_groups%ROWTYPE;
  _hq public.schools%ROWTYPE;
  _new_id uuid;
  _admin record;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.auth_is_group_admin() THEN
    RAISE EXCEPTION 'Apenas o administrador do grupo pode criar campi';
  END IF;
  IF _name IS NULL OR length(trim(_name)) = 0 THEN
    RAISE EXCEPTION 'School name is required';
  END IF;
  IF _year_label IS NULL OR length(trim(_year_label)) = 0 THEN
    RAISE EXCEPTION 'Academic year is required';
  END IF;

  _current := public.get_my_school();
  SELECT * INTO _hq FROM public.schools WHERE id = _current;
  IF _hq.id IS NULL OR _hq.group_id IS NULL THEN
    RAISE EXCEPTION 'Grupo da escola não encontrado';
  END IF;
  SELECT * INTO _group FROM public.school_groups WHERE id = _hq.group_id;
  IF _group.id IS NULL THEN
    RAISE EXCEPTION 'Grupo da escola não encontrado';
  END IF;

  INSERT INTO public.schools (
    name, nif, address, logo_url, primary_color, secondary_color,
    group_id, trial_started_at, trial_ends_at, subscription_status,
    subscription_cancelled_at, subscription_terms_accepted_at, subscription_terms_accepted_by
  ) VALUES (
    trim(_name),
    _hq.nif,
    NULLIF(trim(coalesce(_address, '')), ''),
    _hq.logo_url,
    coalesce(_hq.primary_color, '#2563eb'),
    coalesce(_hq.secondary_color, '#1e293b'),
    _group.id,
    _group.trial_started_at,
    _group.trial_ends_at,
    _group.subscription_status,
    _group.subscription_cancelled_at,
    _group.subscription_terms_accepted_at,
    _group.subscription_terms_accepted_by
  )
  RETURNING id INTO _new_id;

  INSERT INTO public.academic_years (school_id, label, start_date, end_date, is_active)
  VALUES (_new_id, trim(_year_label), _year_start, _year_end, true);

  INSERT INTO public.saas_platform_module_locks (school_id, module_key, disabled_at, disabled_by)
  SELECT _new_id, l.module_key, l.disabled_at, l.disabled_by
  FROM public.saas_platform_module_locks l
  WHERE l.school_id = COALESCE(_group.hq_school_id, _hq.id)
  ON CONFLICT DO NOTHING;

  FOR _admin IN
    SELECT DISTINCT m.profile_id
    FROM public.school_memberships m
    JOIN public.schools s ON s.id = m.school_id
    WHERE s.group_id = _group.id
      AND m.is_group_admin = true
  LOOP
    INSERT INTO public.school_memberships (profile_id, school_id, role, is_group_admin)
    VALUES (_admin.profile_id, _new_id, 'ADMIN'::public.user_role, true)
    ON CONFLICT (profile_id, school_id) DO UPDATE
      SET role = 'ADMIN'::public.user_role, is_group_admin = true;
  END LOOP;

  RETURN _new_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_campus_school(text, text, text, date, date) TO authenticated;

-- Onboarding: criar grupo + membership
CREATE OR REPLACE FUNCTION public.create_school_with_admin(
  _name text, _nif text, _address text, _logo_url text,
  _primary_color text, _secondary_color text,
  _year_label text, _year_start date, _year_end date
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _user_id uuid := auth.uid();
  _existing_school uuid;
  _new_school_id uuid;
  _group_id uuid;
BEGIN
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT school_id INTO _existing_school FROM public.profiles WHERE id = _user_id;
  IF _existing_school IS NOT NULL THEN
    RAISE EXCEPTION 'User already belongs to a school';
  END IF;

  IF _name IS NULL OR length(trim(_name)) = 0 THEN
    RAISE EXCEPTION 'School name is required';
  END IF;

  INSERT INTO public.school_groups (name, nif)
  VALUES (trim(_name), NULLIF(trim(coalesce(_nif, '')), ''))
  RETURNING id INTO _group_id;

  INSERT INTO public.schools (
    name, nif, address, logo_url, primary_color, secondary_color,
    trial_started_at, trial_ends_at, subscription_status, group_id
  )
  VALUES (
    trim(_name),
    NULLIF(trim(coalesce(_nif, '')), ''),
    NULLIF(trim(coalesce(_address, '')), ''),
    _logo_url,
    coalesce(_primary_color, '#2563eb'),
    coalesce(_secondary_color, '#1e293b'),
    now(),
    now() + interval '30 days',
    'trialing',
    _group_id
  )
  RETURNING id INTO _new_school_id;

  UPDATE public.school_groups
  SET hq_school_id = _new_school_id
  WHERE id = _group_id;

  UPDATE public.saas_subscriptions
  SET group_id = _group_id
  WHERE school_id = _new_school_id;

  UPDATE public.profiles
  SET school_id = _new_school_id,
      active_school_id = _new_school_id,
      role = 'ADMIN'::public.user_role
  WHERE id = _user_id;

  INSERT INTO public.school_memberships (profile_id, school_id, role, is_group_admin)
  VALUES (_user_id, _new_school_id, 'ADMIN'::public.user_role, true)
  ON CONFLICT (profile_id, school_id) DO UPDATE
    SET role = 'ADMIN'::public.user_role, is_group_admin = true;

  INSERT INTO public.academic_years (school_id, label, start_date, end_date, is_active)
  VALUES (_new_school_id, trim(_year_label), _year_start, _year_end, true);

  RETURN _new_school_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Faturação SaaS do grupo
-- ---------------------------------------------------------------------------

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
    WHERE (_group_id IS NOT NULL AND s.group_id = _group_id)
       OR st.school_id = _bill_school;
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
  _bill_school uuid;
  _group_id uuid;
BEGIN
  IF _school_id IS NULL OR (
    _school_id <> public.get_my_school()
    AND _school_id <> public.get_my_billing_school_id()
  ) THEN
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

  _bill_school := COALESCE(public.school_billing_hq_id(public.get_my_school()), public.get_my_school());
  SELECT group_id INTO _group_id FROM public.schools WHERE id = _bill_school;

  PERFORM 1 FROM public.schools s WHERE s.id = _bill_school FOR UPDATE;
  SELECT COALESCE(g.subscription_status, s.subscription_status) INTO _status
  FROM public.schools s
  LEFT JOIN public.school_groups g ON g.id = s.group_id
  WHERE s.id = _bill_school;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Escola não encontrada';
  END IF;

  IF lower(trim(COALESCE(_status, ''))) = 'active' THEN
    RAISE EXCEPTION 'A subscrição já está activa';
  END IF;

  _price := CASE WHEN _cycle = 'SEMESTRAL' THEN 1200 ELSE 1000 END;
  _total := _price * _licensed_students;
  _suffix := substr(_bill_school::text, 1, 4);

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

  IF _group_id IS NOT NULL THEN
    UPDATE public.school_groups
    SET
      subscription_status = 'active',
      subscription_cancelled_at = NULL,
      subscription_terms_accepted_at = now(),
      subscription_terms_accepted_by = auth.uid()
    WHERE id = _group_id;
  ELSE
    UPDATE public.schools
    SET
      subscription_status = 'active',
      subscription_cancelled_at = NULL,
      subscription_terms_accepted_at = now(),
      subscription_terms_accepted_by = auth.uid()
    WHERE id = _bill_school;
  END IF;

  SELECT id INTO _sub_id
  FROM public.saas_subscriptions
  WHERE (_group_id IS NOT NULL AND group_id = _group_id)
     OR school_id = _bill_school
  LIMIT 1;

  IF _sub_id IS NULL THEN
    INSERT INTO public.saas_subscriptions (
      school_id, group_id, plan_type, billing_cycle, price_per_student, licensed_students,
      status, last_billing_date, next_billing_date, last_generated_cycle_key
    ) VALUES (
      _bill_school, _group_id, 'Enterprise', _cycle, _price, _licensed_students, 'ACTIVE', _now,
      CASE WHEN _cycle = 'ANNUAL' THEN (_now + INTERVAL '1 year')::date ELSE (_now + INTERVAL '6 months')::date END,
      _cycle_key
    )
    RETURNING id INTO _sub_id;
  ELSE
    UPDATE public.saas_subscriptions
    SET
      group_id = COALESCE(group_id, _group_id),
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
    WHERE school_id = _bill_school AND cycle_key = _cycle_key
  ) THEN
    INSERT INTO public.school_invoices (
      school_id, invoice_number, amount, currency,
      issue_date, due_date, status, description, cycle_key
    ) VALUES (
      _bill_school, _num, _total, 'AOA',
      _issue, _due, 'pending', _desc, _cycle_key
    );
    _invoice_count := 1;
  END IF;

  RETURN _invoice_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.school_billing_hq_id(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_billing_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_has_school_membership(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_is_group_admin() TO authenticated;

-- Lista SaaS: grupo, campi, alunos do grupo e MRR só na sede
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
  group_student_count bigint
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
    )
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

-- Subscrição e faturas SaaS vivem na sede; o admin do grupo no campus activo precisa de as ler.
DROP POLICY IF EXISTS "School invoices viewable by school admins" ON public.school_invoices;
CREATE POLICY "School invoices viewable by school admins"
ON public.school_invoices FOR SELECT TO authenticated
USING (
  public.auth_is_school_admin()
  AND (
    school_id = public.get_my_school()
    OR school_id = public.get_my_billing_school_id()
  )
);

DROP POLICY IF EXISTS "Admins can update their school invoices" ON public.school_invoices;
CREATE POLICY "Admins can update their school invoices"
ON public.school_invoices FOR UPDATE TO authenticated
USING (
  public.auth_is_school_admin()
  AND (
    school_id = public.get_my_school()
    OR school_id = public.get_my_billing_school_id()
  )
)
WITH CHECK (
  public.auth_is_school_admin()
  AND (
    school_id = public.get_my_school()
    OR school_id = public.get_my_billing_school_id()
  )
);

DROP POLICY IF EXISTS "Admins view their subscription" ON public.saas_subscriptions;
CREATE POLICY "Admins view their subscription"
ON public.saas_subscriptions FOR SELECT TO authenticated
USING (
  public.auth_is_school_admin()
  AND (
    school_id = public.get_my_school()
    OR school_id = public.get_my_billing_school_id()
    OR group_id = (SELECT s.group_id FROM public.schools s WHERE s.id = public.get_my_school())
  )
);

DROP POLICY IF EXISTS "Admins update their subscription cycle" ON public.saas_subscriptions;
CREATE POLICY "Admins update their subscription cycle"
ON public.saas_subscriptions FOR UPDATE TO authenticated
USING (
  public.auth_is_school_admin()
  AND (
    school_id = public.get_my_school()
    OR school_id = public.get_my_billing_school_id()
  )
)
WITH CHECK (
  public.auth_is_school_admin()
  AND (
    school_id = public.get_my_school()
    OR school_id = public.get_my_billing_school_id()
  )
);

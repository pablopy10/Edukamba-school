-- Filiais do mesmo grupo partilham o NIF da instituição. A unicidade fica no grupo.

ALTER TABLE public.schools DROP CONSTRAINT IF EXISTS schools_nif_key;
DROP INDEX IF EXISTS public.schools_nif_key;

CREATE UNIQUE INDEX IF NOT EXISTS school_groups_nif_key
  ON public.school_groups (nif)
  WHERE nif IS NOT NULL AND length(trim(nif)) > 0;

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
    RAISE EXCEPTION 'Apenas o administrador do grupo pode criar filiais escolares';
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
    COALESCE(NULLIF(trim(coalesce(_group.nif, '')), ''), _hq.nif),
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
      AND s.closed_at IS NULL
  LOOP
    INSERT INTO public.school_memberships (profile_id, school_id, role, is_group_admin)
    VALUES (_admin.profile_id, _new_id, 'ADMIN'::public.user_role, true)
    ON CONFLICT (profile_id, school_id) DO UPDATE
      SET role = 'ADMIN'::public.user_role, is_group_admin = true;
  END LOOP;

  RETURN _new_id;
END;
$$;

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
  _nif_clean text := NULLIF(trim(coalesce(_nif, '')), '');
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

  IF _nif_clean IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.school_groups g WHERE g.nif = _nif_clean
  ) THEN
    RAISE EXCEPTION 'Já existe uma escola com este NIF';
  END IF;

  INSERT INTO public.school_groups (name, nif)
  VALUES (trim(_name), _nif_clean)
  RETURNING id INTO _group_id;

  INSERT INTO public.schools (
    name, nif, address, logo_url, primary_color, secondary_color,
    trial_started_at, trial_ends_at, subscription_status, group_id
  )
  VALUES (
    trim(_name),
    _nif_clean,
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

-- Mensagens visíveis: filial escolar (substitui campus/campi).

COMMENT ON COLUMN public.profiles.active_school_id IS
  'Filial escolar activa na sessão. get_my_school() usa este valor quando existe membership válida.';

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
      RAISE EXCEPTION 'Sem acesso a esta filial escolar';
    END IF;
  END IF;
  RETURN NEW;
END;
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

  UPDATE public.profiles
  SET active_school_id = _school_id
  WHERE id = _uid;

  RETURN _school_id;
END;
$$;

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

-- Mesclar leads duplicados do mesmo cliente (escola).
-- Mantém um lead, reatribui applications.lead_id e apaga os restantes.

CREATE OR REPLACE FUNCTION public.merge_school_leads(
  p_keep_id uuid,
  p_merge_ids uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _keep public.school_leads%ROWTYPE;
  _other public.school_leads%ROWTYPE;
  _merge_ids uuid[];
  _status_rank int;
  _best_status text;
  _best_rank int := -1;
  _notes text;
  _extra text;
  _id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF NOT public.auth_is_school_admin() THEN
    RAISE EXCEPTION 'Sem permissão para mesclar leads';
  END IF;

  IF p_keep_id IS NULL THEN
    RAISE EXCEPTION 'Lead principal em falta';
  END IF;

  _merge_ids := ARRAY(
    SELECT DISTINCT x
    FROM unnest(COALESCE(p_merge_ids, ARRAY[]::uuid[])) AS x
    WHERE x IS NOT NULL AND x <> p_keep_id
  );

  IF COALESCE(array_length(_merge_ids, 1), 0) < 1 THEN
    RAISE EXCEPTION 'Seleccione pelo menos um lead para fundir no principal';
  END IF;

  SELECT * INTO _keep
  FROM public.school_leads
  WHERE id = p_keep_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead principal não encontrado';
  END IF;

  _school_id := public.get_my_school();
  IF _school_id IS NULL OR _keep.school_id <> _school_id THEN
    RAISE EXCEPTION 'Lead fora da escola actual';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.school_leads l
    WHERE l.id = ANY (_merge_ids)
      AND l.school_id <> _keep.school_id
  ) THEN
    RAISE EXCEPTION 'Todos os leads têm de ser da mesma escola';
  END IF;

  IF (
    SELECT count(*)::int
    FROM public.school_leads l
    WHERE l.id = ANY (_merge_ids)
  ) <> array_length(_merge_ids, 1) THEN
    RAISE EXCEPTION 'Um ou mais leads a mesclar não existem';
  END IF;

  _notes := COALESCE(_keep.notes, '');
  _best_status := _keep.status;
  _best_rank := CASE _keep.status
    WHEN 'matriculado' THEN 5
    WHEN 'pre_matricula' THEN 4
    WHEN 'visita_agendada' THEN 3
    WHEN 'contactado' THEN 2
    WHEN 'novo' THEN 1
    WHEN 'perdido' THEN 0
    ELSE 1
  END;

  FOREACH _id IN ARRAY _merge_ids
  LOOP
    SELECT * INTO _other
    FROM public.school_leads
    WHERE id = _id
    FOR UPDATE;

    IF _keep.parent_email IS NULL AND _other.parent_email IS NOT NULL THEN
      _keep.parent_email := _other.parent_email;
    END IF;
    IF _keep.student_name IS NULL AND _other.student_name IS NOT NULL THEN
      _keep.student_name := _other.student_name;
    END IF;
    IF _keep.desired_grade IS NULL AND _other.desired_grade IS NOT NULL THEN
      _keep.desired_grade := _other.desired_grade;
    END IF;
    IF _keep.desired_shift IS NULL AND _other.desired_shift IS NOT NULL THEN
      _keep.desired_shift := _other.desired_shift;
    END IF;
    IF _keep.preferred_visit_date IS NULL AND _other.preferred_visit_date IS NOT NULL THEN
      _keep.preferred_visit_date := _other.preferred_visit_date;
    END IF;
    IF _keep.assigned_to IS NULL AND _other.assigned_to IS NOT NULL THEN
      _keep.assigned_to := _other.assigned_to;
    END IF;
    IF _keep.utm_source IS NULL AND _other.utm_source IS NOT NULL THEN
      _keep.utm_source := _other.utm_source;
    END IF;
    IF _keep.welcome_message IS NULL AND _other.welcome_message IS NOT NULL THEN
      _keep.welcome_message := _other.welcome_message;
    END IF;
    IF length(trim(COALESCE(_keep.parent_name, ''))) < 2 AND length(trim(COALESCE(_other.parent_name, ''))) >= 2 THEN
      _keep.parent_name := _other.parent_name;
    END IF;
    IF length(trim(COALESCE(_keep.parent_phone, ''))) < 8 AND length(trim(COALESCE(_other.parent_phone, ''))) >= 8 THEN
      _keep.parent_phone := _other.parent_phone;
    END IF;

    _status_rank := CASE _other.status
      WHEN 'matriculado' THEN 5
      WHEN 'pre_matricula' THEN 4
      WHEN 'visita_agendada' THEN 3
      WHEN 'contactado' THEN 2
      WHEN 'novo' THEN 1
      WHEN 'perdido' THEN 0
      ELSE 1
    END;
    IF _status_rank > _best_rank THEN
      _best_rank := _status_rank;
      _best_status := _other.status;
    END IF;

    _extra := trim(COALESCE(_other.notes, ''));
    IF length(_extra) > 0 AND position(_extra IN _notes) = 0 THEN
      IF length(trim(_notes)) > 0 THEN
        _notes := trim(_notes) || E'\n\n--- mesclado (' || to_char(_other.created_at, 'YYYY-MM-DD') || ') ---\n' || _extra;
      ELSE
        _notes := _extra;
      END IF;
    END IF;

    _extra := format(
      'Fonte %s · %s · %s',
      COALESCE(_other.source, '?'),
      COALESCE(_other.parent_phone, ''),
      to_char(_other.created_at, 'YYYY-MM-DD HH24:MI')
    );
    IF position(_extra IN _notes) = 0 THEN
      IF length(trim(_notes)) > 0 THEN
        _notes := trim(_notes) || E'\n' || _extra;
      ELSE
        _notes := _extra;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.school_leads
  SET
    parent_name = _keep.parent_name,
    parent_phone = _keep.parent_phone,
    parent_email = _keep.parent_email,
    student_name = _keep.student_name,
    desired_grade = _keep.desired_grade,
    desired_shift = _keep.desired_shift,
    preferred_visit_date = _keep.preferred_visit_date,
    notes = nullif(trim(_notes), ''),
    status = _best_status,
    assigned_to = _keep.assigned_to,
    utm_source = _keep.utm_source,
    welcome_message = _keep.welcome_message,
    updated_at = now()
  WHERE id = p_keep_id;

  UPDATE public.applications
  SET lead_id = p_keep_id, updated_at = now()
  WHERE lead_id = ANY (_merge_ids);

  DELETE FROM public.school_leads
  WHERE id = ANY (_merge_ids);

  RETURN p_keep_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.merge_school_leads(uuid, uuid[]) TO authenticated;

COMMENT ON FUNCTION public.merge_school_leads(uuid, uuid[]) IS
  'Fundir leads duplicados: mantém p_keep_id, reatribui candidaturas e apaga p_merge_ids.';

-- Website institucional por escola + CRM de leads (captação).

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.events.is_public IS
  'Se true e type=comunicado, pode aparecer no site público da escola.';

CREATE TABLE IF NOT EXISTS public.school_websites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL UNIQUE REFERENCES public.schools(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  is_published boolean NOT NULL DEFAULT false,
  template_id text NOT NULL DEFAULT 'modern-academy'
    CHECK (template_id IN (
      'modern-academy',
      'classic-prestige',
      'kids-vibrant',
      'tech-future',
      'editorial-minimal'
    )),
  primary_color text,
  secondary_color text,
  font_pair text,
  hero_title text,
  hero_subtitle text,
  hero_badge text,
  hero_media_url text,
  hero_cta_text text,
  about_title text,
  about_description text,
  mission text,
  vision text,
  values jsonb NOT NULL DEFAULT '[]'::jsonb,
  director_quote jsonb NOT NULL DEFAULT '{}'::jsonb,
  stats jsonb NOT NULL DEFAULT '[]'::jsonb,
  gallery jsonb NOT NULL DEFAULT '[]'::jsonb,
  testimonials jsonb NOT NULL DEFAULT '[]'::jsonb,
  faq jsonb NOT NULL DEFAULT '[]'::jsonb,
  contact_info jsonb NOT NULL DEFAULT '{}'::jsonb,
  social_links jsonb NOT NULL DEFAULT '{}'::jsonb,
  seo_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  auto_whatsapp_reply boolean NOT NULL DEFAULT true,
  whatsapp_welcome_template text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_websites_slug_format CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

CREATE INDEX IF NOT EXISTS school_websites_published_slug_idx
  ON public.school_websites (slug)
  WHERE is_published = true;

CREATE TABLE IF NOT EXISTS public.school_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'website_form'
    CHECK (source IN ('website_form', 'website_visit_schedule', 'whatsapp', 'manual')),
  parent_name text NOT NULL,
  parent_phone text NOT NULL,
  parent_email text,
  student_name text,
  desired_grade text,
  desired_shift text
    CHECK (desired_shift IS NULL OR desired_shift IN ('Manhã', 'Tarde', 'Integral')),
  preferred_visit_date timestamptz,
  notes text,
  status text NOT NULL DEFAULT 'novo'
    CHECK (status IN ('novo', 'contactado', 'visita_agendada', 'pre_matricula', 'matriculado', 'perdido')),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  utm_source text,
  welcome_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS school_leads_school_status_idx
  ON public.school_leads (school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS school_leads_school_created_idx
  ON public.school_leads (school_id, created_at DESC);

ALTER TABLE public.school_websites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Published school websites are publicly readable" ON public.school_websites;
CREATE POLICY "Published school websites are publicly readable"
ON public.school_websites FOR SELECT TO anon, authenticated
USING (is_published = true);

DROP POLICY IF EXISTS "School admins manage their website" ON public.school_websites;
CREATE POLICY "School admins manage their website"
ON public.school_websites FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_admin())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_admin());

DROP POLICY IF EXISTS "School staff manage leads" ON public.school_leads;
CREATE POLICY "School staff manage leads"
ON public.school_leads FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_admin())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_admin());

-- Public site payload
CREATE OR REPLACE FUNCTION public.get_public_school_site(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _w public.school_websites%ROWTYPE;
  _school jsonb;
  _offerings jsonb;
  _news jsonb;
BEGIN
  IF p_slug IS NULL OR length(trim(p_slug)) < 2 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO _w
  FROM public.school_websites
  WHERE slug = lower(trim(p_slug)) AND is_published = true;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'logo_url', s.logo_url,
    'primary_color', s.primary_color,
    'secondary_color', s.secondary_color,
    'address', s.address,
    'nif', s.nif
  ) INTO _school
  FROM public.schools s
  WHERE s.id = _w.school_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'type', c.type,
      'description', c.description
    ) ORDER BY c.name
  ), '[]'::jsonb)
  INTO _offerings
  FROM public.courses c
  WHERE c.school_id = _w.school_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'title', e.title,
      'event_date', e.event_date,
      'description', e.description,
      'location', e.location
    ) ORDER BY e.event_date DESC
  ), '[]'::jsonb)
  INTO _news
  FROM (
    SELECT *
    FROM public.events e
    WHERE e.school_id = _w.school_id
      AND e.is_public = true
      AND lower(trim(COALESCE(e.type, ''))) = 'comunicado'
    ORDER BY e.event_date DESC
    LIMIT 12
  ) e;

  RETURN jsonb_build_object(
    'website', to_jsonb(_w),
    'school', _school,
    'offerings', _offerings,
    'news', _news
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_school_site(text) TO anon, authenticated;

-- Lead intake with basic rate limit + staff notify
CREATE OR REPLACE FUNCTION public.submit_school_lead(
  p_slug text,
  p_source text,
  p_parent_name text,
  p_parent_phone text,
  p_parent_email text DEFAULT NULL,
  p_student_name text DEFAULT NULL,
  p_desired_grade text DEFAULT NULL,
  p_desired_shift text DEFAULT NULL,
  p_preferred_visit_date timestamptz DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_utm_source text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _w public.school_websites%ROWTYPE;
  _phone text;
  _name text;
  _source text;
  _shift text;
  _recent int;
  _lead_id uuid;
  _welcome text;
  _msg text;
  _staff record;
BEGIN
  IF p_slug IS NULL OR length(trim(p_slug)) < 2 THEN
    RAISE EXCEPTION 'Site inválido';
  END IF;

  SELECT * INTO _w
  FROM public.school_websites
  WHERE slug = lower(trim(p_slug)) AND is_published = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Site não publicado';
  END IF;

  _name := left(trim(COALESCE(p_parent_name, '')), 120);
  _phone := regexp_replace(trim(COALESCE(p_parent_phone, '')), '[^0-9+]', '', 'g');
  IF length(_name) < 2 OR length(_phone) < 8 THEN
    RAISE EXCEPTION 'Nome e telefone são obrigatórios';
  END IF;

  _source := COALESCE(nullif(trim(p_source), ''), 'website_form');
  IF _source NOT IN ('website_form', 'website_visit_schedule', 'whatsapp', 'manual') THEN
    _source := 'website_form';
  END IF;

  _shift := nullif(trim(COALESCE(p_desired_shift, '')), '');
  IF _shift IS NOT NULL AND _shift NOT IN ('Manhã', 'Tarde', 'Integral') THEN
    _shift := NULL;
  END IF;

  SELECT count(*)::int INTO _recent
  FROM public.school_leads
  WHERE school_id = _w.school_id
    AND parent_phone = _phone
    AND created_at > now() - interval '1 hour';

  IF _recent >= 5 THEN
    RAISE EXCEPTION 'Demasiados pedidos. Tente mais tarde.';
  END IF;

  _welcome := COALESCE(_w.whatsapp_welcome_template,
    'Olá {{parent_name}}! Obrigado pelo interesse na nossa escola. Em breve entraremos em contacto sobre {{desired_grade}}.');
  _msg := replace(replace(_welcome, '{{parent_name}}', _name), '{{desired_grade}}', COALESCE(nullif(trim(p_desired_grade), ''), 'a classe pretendida'));

  IF COALESCE(_w.auto_whatsapp_reply, true) THEN
    IF p_notes IS NULL OR length(trim(p_notes)) = 0 THEN
      p_notes := 'Mensagem de boas-vindas sugerida: ' || _msg;
    ELSE
      p_notes := trim(p_notes) || E'\n\nMensagem de boas-vindas sugerida: ' || _msg;
    END IF;
  END IF;

  INSERT INTO public.school_leads (
    school_id, source, parent_name, parent_phone, parent_email,
    student_name, desired_grade, desired_shift, preferred_visit_date,
    notes, status, utm_source, welcome_message
  ) VALUES (
    _w.school_id, _source, _name, _phone, nullif(trim(COALESCE(p_parent_email, '')), ''),
    nullif(trim(COALESCE(p_student_name, '')), ''),
    nullif(trim(COALESCE(p_desired_grade, '')), ''),
    _shift, p_preferred_visit_date,
    nullif(trim(COALESCE(p_notes, '')), ''),
    'novo', nullif(trim(COALESCE(p_utm_source, '')), ''),
    CASE WHEN COALESCE(_w.auto_whatsapp_reply, true) THEN _msg ELSE NULL END
  )
  RETURNING id INTO _lead_id;

  FOR _staff IN
    SELECT id
    FROM public.profiles
    WHERE school_id = _w.school_id
      AND COALESCE(is_active, true) = true
      AND role = ANY (ARRAY[
        'ADMIN'::public.user_role,
        'DIRECTOR'::public.user_role,
        'SECRETARY'::public.user_role,
        'RECEPTIONIST'::public.user_role
      ])
  LOOP
    INSERT INTO public.notifications (
      recipient_id, school_id, category, title, description, link, status
    ) VALUES (
      _staff.id,
      _w.school_id,
      'lead',
      'Novo lead do website',
      _name || ' · ' || _phone || COALESCE(' · ' || nullif(trim(COALESCE(p_desired_grade, '')), ''), ''),
      '/leads',
      'unread'
    );
  END LOOP;

  RETURN _lead_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_school_lead(
  text, text, text, text, text, text, text, text, timestamptz, text, text
) TO anon, authenticated;

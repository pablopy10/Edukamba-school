-- Domínios próprios e resolução por host para sites escolares.

ALTER TABLE public.school_websites
  ADD COLUMN IF NOT EXISTS custom_domain text,
  ADD COLUMN IF NOT EXISTS domain_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS domain_verification_data jsonb,
  ADD COLUMN IF NOT EXISTS domain_last_checked_at timestamptz;

COMMENT ON COLUMN public.school_websites.custom_domain IS
  'Domínio próprio da escola (minúsculas, sem esquema/path), ex.: colegiohorizonte.co.ao';
COMMENT ON COLUMN public.school_websites.domain_verified IS
  'True quando a Vercel confirma DNS/SSL do custom_domain.';
COMMENT ON COLUMN public.school_websites.domain_verification_data IS
  'Payload de verificação DNS (TXT/CNAME) devolvido pela Vercel.';
COMMENT ON COLUMN public.school_websites.domain_last_checked_at IS
  'Última verificação do estado do domínio na Vercel.';

CREATE OR REPLACE FUNCTION public.tg_school_websites_normalize_custom_domain()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  d text;
BEGIN
  IF NEW.custom_domain IS NULL OR length(trim(NEW.custom_domain)) = 0 THEN
    NEW.custom_domain := NULL;
    RETURN NEW;
  END IF;

  d := lower(trim(NEW.custom_domain));
  d := regexp_replace(d, '^https?://', '');
  d := regexp_replace(d, '/.*$', '');
  d := regexp_replace(d, ':\d+$', '');
  d := trim(both '.' from d);

  IF d !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' THEN
    RAISE EXCEPTION 'Domínio inválido';
  END IF;

  NEW.custom_domain := d;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS school_websites_normalize_custom_domain ON public.school_websites;
CREATE TRIGGER school_websites_normalize_custom_domain
BEFORE INSERT OR UPDATE OF custom_domain ON public.school_websites
FOR EACH ROW EXECUTE FUNCTION public.tg_school_websites_normalize_custom_domain();

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_websites_custom_domain
  ON public.school_websites (custom_domain)
  WHERE custom_domain IS NOT NULL;

-- Resolve site público por host (subdomínio plataforma ou domínio próprio verificado).
CREATE OR REPLACE FUNCTION public.resolve_school_website_by_host(p_host text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _host text;
  _root text := lower(trim(COALESCE(current_setting('app.settings.root_domain', true), 'edukamba.ao')));
  _slug text;
  _w public.school_websites%ROWTYPE;
BEGIN
  IF p_host IS NULL OR length(trim(p_host)) < 3 THEN
    RETURN NULL;
  END IF;

  _host := lower(trim(p_host));
  _host := regexp_replace(_host, ':\d+$', '');
  _host := trim(both '.' from _host);

  -- Subdomínio {slug}.edukamba.ao
  IF _host LIKE '%.' || _root AND _host <> _root AND _host <> ('www.' || _root) THEN
    _slug := split_part(_host, '.', 1);
    IF _slug IS NOT NULL AND _slug <> 'www' AND _slug <> 'app' AND _slug <> 'api' THEN
      SELECT * INTO _w
      FROM public.school_websites
      WHERE slug = _slug AND is_published = true
      LIMIT 1;
      IF FOUND THEN
        RETURN jsonb_build_object(
          'slug', _w.slug,
          'school_id', _w.school_id,
          'source', 'subdomain'
        );
      END IF;
    END IF;
  END IF;

  -- Domínio próprio (com ou sem www.)
  SELECT * INTO _w
  FROM public.school_websites
  WHERE is_published = true
    AND domain_verified = true
    AND custom_domain IS NOT NULL
    AND (
      custom_domain = _host
      OR custom_domain = regexp_replace(_host, '^www\.', '')
      OR ('www.' || custom_domain) = _host
      OR custom_domain = ('www.' || regexp_replace(_host, '^www\.', ''))
    )
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'slug', _w.slug,
      'school_id', _w.school_id,
      'source', 'custom_domain',
      'custom_domain', _w.custom_domain
    );
  END IF;

  RETURN NULL;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_school_website_by_host(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_school_website_slug_available(
  p_slug text,
  p_exclude_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM public.school_websites w
    WHERE w.slug = lower(trim(p_slug))
      AND (p_exclude_id IS NULL OR w.id <> p_exclude_id)
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_school_website_slug_available(text, uuid) TO authenticated;

-- ============================================================================
-- Séries fiscais AGT v2: description + is_default + séries padrão com ano
-- (FT2026, FR2026, …) e formato de número FR2026/1 quando o código inclui o tipo.
-- ============================================================================

-- ─── 1. Colunas novas ───────────────────────────────────────────────────────

ALTER TABLE public.fiscal_series
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_default_series_per_doc_type
  ON public.fiscal_series (school_id, document_type)
  WHERE is_default = true AND is_active = true;

DO $$
BEGIN
  ALTER TABLE public.fiscal_series
    ADD CONSTRAINT fiscal_series_code_format_check
    CHECK (series_code ~ '^[A-Z0-9]{3,15}$');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ─── 2. Formatação do número de documento ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.format_fiscal_document_number(
  _doc_type text,
  _series_code text,
  _doc_number integer
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
DECLARE
  v_type text := upper(trim(COALESCE(_doc_type, '')));
  v_series text := upper(trim(COALESCE(_series_code, '')));
BEGIN
  IF v_type = '' OR v_series = '' OR _doc_number IS NULL OR _doc_number < 1 THEN
    RAISE EXCEPTION 'Parâmetros inválidos para format_fiscal_document_number';
  END IF;
  -- Série já inclui o tipo (ex.: FR2026) → FR2026/1
  IF left(v_series, length(v_type)) = v_type THEN
    RETURN v_series || '/' || _doc_number::text;
  END IF;
  -- Legado (ex.: EDK) → FR EDK/1
  RETURN v_type || ' ' || v_series || '/' || _doc_number::text;
END;
$fn$;

REVOKE ALL ON FUNCTION public.format_fiscal_document_number(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.format_fiscal_document_number(text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.format_fiscal_document_number(text, text, integer) TO service_role;

-- ─── 3. ensure_default_fiscal_series ────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.ensure_default_fiscal_series(
  _school_id uuid,
  _fiscal_year integer DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_year integer := COALESCE(_fiscal_year, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_types text[] := ARRAY['FT', 'FR', 'RC', 'NC', 'ND', 'RE'];
  v_type text;
  v_code text;
  v_id uuid;
  v_created int := 0;
  v_ensured int := 0;
BEGIN
  IF _school_id IS NULL THEN
    RAISE EXCEPTION 'school_id obrigatório';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role'
     AND public.get_my_school() IS DISTINCT FROM _school_id
     AND COALESCE(public.get_auth_role()::text, '') IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  FOREACH v_type IN ARRAY v_types LOOP
    v_code := v_type || v_year::text;

    SELECT fs.id INTO v_id
    FROM public.fiscal_series fs
    WHERE fs.school_id = _school_id
      AND fs.series_code = v_code
      AND fs.document_type = v_type
      AND fs.fiscal_year = v_year;

    IF v_id IS NULL THEN
      -- Limpar outros defaults activos deste tipo antes de inserir o novo default
      UPDATE public.fiscal_series fs
      SET is_default = false, updated_at = now()
      WHERE fs.school_id = _school_id
        AND fs.document_type = v_type
        AND fs.is_default = true
        AND fs.is_active = true;

      INSERT INTO public.fiscal_series (
        school_id, series_code, document_type, fiscal_year,
        starting_number, current_number, documents_emitted_count, last_hash,
        description, is_default, is_active, is_closed
      ) VALUES (
        _school_id, v_code, v_type, v_year,
        1, 0, 0, '',
        'Série Padrão ' || v_year::text, true, true, false
      )
      RETURNING id INTO v_id;
      v_created := v_created + 1;
    ELSE
      -- Garantir que esta série do ano é a default activa (se ainda activa)
      UPDATE public.fiscal_series fs
      SET is_default = false, updated_at = now()
      WHERE fs.school_id = _school_id
        AND fs.document_type = v_type
        AND fs.is_default = true
        AND fs.is_active = true
        AND fs.id IS DISTINCT FROM v_id;

      UPDATE public.fiscal_series fs
      SET is_default = true,
          is_active = true,
          description = COALESCE(NULLIF(trim(fs.description), ''), 'Série Padrão ' || v_year::text),
          updated_at = now()
      WHERE fs.id = v_id
        AND fs.is_closed = false;
    END IF;

    v_ensured := v_ensured + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'fiscal_year', v_year,
    'ensured', v_ensured,
    'created', v_created
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.ensure_default_fiscal_series(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_default_fiscal_series(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_default_fiscal_series(uuid, integer) TO service_role;

-- ─── 4. Resolver série padrão (código) ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.resolve_default_fiscal_series_code(
  _school_id uuid,
  _doc_type text,
  _fiscal_year integer DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_type text := upper(trim(COALESCE(_doc_type, '')));
  v_year integer := COALESCE(_fiscal_year, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_code text;
BEGIN
  IF _school_id IS NULL OR v_type = '' THEN
    RAISE EXCEPTION 'school_id e doc_type obrigatórios';
  END IF;

  -- Preferir default activo do mesmo ano
  SELECT fs.series_code INTO v_code
  FROM public.fiscal_series fs
  WHERE fs.school_id = _school_id
    AND fs.document_type = v_type
    AND fs.fiscal_year = v_year
    AND fs.is_default = true
    AND fs.is_active = true
    AND fs.is_closed = false
  LIMIT 1;

  IF v_code IS NOT NULL THEN
    RETURN v_code;
  END IF;

  -- Qualquer default activo do tipo
  SELECT fs.series_code INTO v_code
  FROM public.fiscal_series fs
  WHERE fs.school_id = _school_id
    AND fs.document_type = v_type
    AND fs.is_default = true
    AND fs.is_active = true
    AND fs.is_closed = false
  ORDER BY fs.fiscal_year DESC
  LIMIT 1;

  IF v_code IS NOT NULL THEN
    RETURN v_code;
  END IF;

  -- Auto-provisionar séries do ano e devolver a do tipo
  PERFORM public.ensure_default_fiscal_series(_school_id, v_year);

  SELECT fs.series_code INTO v_code
  FROM public.fiscal_series fs
  WHERE fs.school_id = _school_id
    AND fs.document_type = v_type
    AND fs.fiscal_year = v_year
    AND fs.is_default = true
    AND fs.is_active = true
  LIMIT 1;

  IF v_code IS NULL THEN
    v_code := v_type || v_year::text;
  END IF;

  RETURN v_code;
END;
$fn$;

REVOKE ALL ON FUNCTION public.resolve_default_fiscal_series_code(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_default_fiscal_series_code(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_default_fiscal_series_code(uuid, text, integer) TO service_role;

-- ─── 5. Definir / encerrar série (UI) ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.set_fiscal_series_default(_series_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_row public.fiscal_series%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.fiscal_series WHERE id = _series_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Série não encontrada';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role'
     AND public.get_my_school() IS DISTINCT FROM v_row.school_id
     AND COALESCE(public.get_auth_role()::text, '') IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  IF NOT v_row.is_active OR v_row.is_closed THEN
    RAISE EXCEPTION 'Só séries activas podem ser definidas como padrão.';
  END IF;

  UPDATE public.fiscal_series fs
  SET is_default = false, updated_at = now()
  WHERE fs.school_id = v_row.school_id
    AND fs.document_type = v_row.document_type
    AND fs.is_default = true
    AND fs.is_active = true
    AND fs.id IS DISTINCT FROM v_row.id;

  UPDATE public.fiscal_series
  SET is_default = true, updated_at = now()
  WHERE id = v_row.id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.set_fiscal_series_default(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_fiscal_series_default(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.close_fiscal_series(_series_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_row public.fiscal_series%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.fiscal_series WHERE id = _series_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Série não encontrada';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role'
     AND public.get_my_school() IS DISTINCT FROM v_row.school_id
     AND COALESCE(public.get_auth_role()::text, '') IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  UPDATE public.fiscal_series
  SET is_closed = true,
      is_active = false,
      is_default = false,
      updated_at = now()
  WHERE id = v_row.id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.close_fiscal_series(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.close_fiscal_series(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_fiscal_series(
  _school_id uuid,
  _series_code text,
  _doc_type text,
  _fiscal_year integer,
  _description text DEFAULT NULL,
  _set_default boolean DEFAULT false,
  _starting_number integer DEFAULT 1
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_code text := upper(trim(COALESCE(_series_code, '')));
  v_type text := upper(trim(COALESCE(_doc_type, '')));
  v_year integer := COALESCE(_fiscal_year, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_start integer := GREATEST(COALESCE(_starting_number, 1), 1);
  v_id uuid;
BEGIN
  IF _school_id IS NULL OR v_code = '' OR v_type = '' THEN
    RAISE EXCEPTION 'school_id, series_code e doc_type obrigatórios';
  END IF;

  IF v_type NOT IN ('FT', 'FR', 'NC', 'ND', 'RC', 'PF', 'RE') THEN
    RAISE EXCEPTION 'doc_type inválido: %', v_type;
  END IF;

  IF v_code !~ '^[A-Z0-9]{3,15}$' THEN
    RAISE EXCEPTION 'series_code inválido (3–15 caracteres A–Z / 0–9).';
  END IF;

  IF public.get_my_school() IS DISTINCT FROM _school_id
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  IF _set_default THEN
    UPDATE public.fiscal_series fs
    SET is_default = false, updated_at = now()
    WHERE fs.school_id = _school_id
      AND fs.document_type = v_type
      AND fs.is_default = true
      AND fs.is_active = true;
  END IF;

  INSERT INTO public.fiscal_series (
    school_id, series_code, document_type, fiscal_year,
    starting_number, current_number, documents_emitted_count, last_hash,
    description, is_default, is_active, is_closed
  ) VALUES (
    _school_id, v_code, v_type, v_year,
    v_start, v_start - 1, 0, '',
    NULLIF(trim(COALESCE(_description, '')), ''),
    COALESCE(_set_default, false),
    true,
    false
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.create_fiscal_series(uuid, text, text, integer, text, boolean, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_fiscal_series(uuid, text, text, integer, text, boolean, integer) TO authenticated;

-- ─── 6. Actualizar reserva local (preferir default + formato) ───────────────

CREATE OR REPLACE FUNCTION public.billing_reserve_series_next_number(
  _school_id UUID,
  _doc_type TEXT,
  _series_code TEXT,
  _fiscal_year INTEGER,
  _document_date DATE
)
RETURNS TABLE (
  series_code TEXT,
  doc_number INTEGER,
  document_number_full TEXT,
  previous_document_hash TEXT,
  last_document_date DATE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_series RECORD;
  v_next_num INTEGER;
  v_doc_full TEXT;
  v_type TEXT := upper(trim(COALESCE(_doc_type, '')));
  v_year INTEGER := COALESCE(_fiscal_year, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_code TEXT := upper(trim(COALESCE(_series_code, '')));
BEGIN
  IF _school_id IS NULL THEN
    RAISE EXCEPTION 'school_id obrigatório';
  END IF;

  IF public.get_my_school() IS DISTINCT FROM _school_id
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN'
     AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  IF v_code = '' OR v_code = 'DEFAULT' OR v_code = 'EDK' THEN
    -- Preferir série padrão do ano; se o caller passou EDK sem existir default com docs,
    -- resolve/cria FT{year}… (mantém EDK se já houver linha EDK com emissões).
    IF v_code = 'EDK' THEN
      SELECT * INTO v_series
      FROM public.fiscal_series fs
      WHERE fs.school_id = _school_id
        AND fs.series_code = 'EDK'
        AND fs.document_type = v_type
        AND fs.fiscal_year = v_year
      FOR UPDATE;
      IF v_series.id IS NOT NULL AND v_series.documents_emitted_count > 0 THEN
        -- Continuar a usar EDK legado
        v_code := 'EDK';
      ELSE
        v_code := public.resolve_default_fiscal_series_code(_school_id, v_type, v_year);
      END IF;
    ELSE
      v_code := public.resolve_default_fiscal_series_code(_school_id, v_type, v_year);
    END IF;
  END IF;

  SELECT * INTO v_series
  FROM public.fiscal_series fs
  WHERE fs.school_id = _school_id
    AND fs.series_code = v_code
    AND fs.document_type = v_type
    AND fs.fiscal_year = v_year
  FOR UPDATE;

  IF v_series.id IS NULL THEN
    INSERT INTO public.fiscal_series (
      school_id, series_code, document_type, fiscal_year,
      starting_number, current_number, documents_emitted_count, last_hash,
      description, is_default, is_active, is_closed
    ) VALUES (
      _school_id, v_code, v_type, v_year,
      1, 0, 0, '',
      CASE WHEN v_code = v_type || v_year::text THEN 'Série Padrão ' || v_year::text ELSE NULL END,
      (v_code = v_type || v_year::text),
      true,
      false
    )
    RETURNING * INTO v_series;
  END IF;

  IF NOT v_series.is_active THEN
    RAISE EXCEPTION 'A série fiscal % encontra-se inativa.', v_series.series_code;
  END IF;

  IF v_series.is_closed THEN
    RAISE EXCEPTION 'A série fiscal % encontra-se encerrada.', v_series.series_code;
  END IF;

  IF v_series.last_document_date IS NOT NULL AND _document_date < v_series.last_document_date THEN
    RAISE EXCEPTION 'Cronologia fiscal AGT violada: a data do documento (%) não pode ser anterior ao último documento emitido (%).',
      _document_date, v_series.last_document_date;
  END IF;

  IF v_series.documents_emitted_count = 0 THEN
    v_next_num := v_series.starting_number;
  ELSE
    v_next_num := v_series.current_number + 1;
  END IF;

  v_doc_full := public.format_fiscal_document_number(v_type, v_series.series_code, v_next_num);

  UPDATE public.fiscal_series fs
  SET current_number = v_next_num,
      documents_emitted_count = v_series.documents_emitted_count + 1,
      updated_at = now()
  WHERE fs.id = v_series.id;

  RETURN QUERY
  SELECT
    v_series.series_code,
    v_next_num,
    v_doc_full,
    v_series.last_hash,
    v_series.last_document_date;
END;
$fn$;

REVOKE ALL ON FUNCTION public.billing_reserve_series_next_number(UUID, TEXT, TEXT, INTEGER, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.billing_reserve_series_next_number(UUID, TEXT, TEXT, INTEGER, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.billing_reserve_series_next_number(UUID, TEXT, TEXT, INTEGER, DATE) TO service_role;

-- ─── 7. emit_fiscal_document_atomic — formato inteligente ───────────────────

CREATE OR REPLACE FUNCTION public.emit_fiscal_document_atomic(
  _payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_school_id uuid := (_payload->>'school_id')::uuid;
  v_doc_type text := upper(trim(COALESCE(_payload->>'doc_type', 'FR')));
  v_series_code text := upper(trim(COALESCE(_payload->>'series_code', '')));
  v_fiscal_year integer := COALESCE((_payload->>'fiscal_year')::integer, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_doc_number integer := (_payload->>'doc_number')::integer;
  v_document_number text := trim(COALESCE(_payload->>'document_number', ''));
  v_invoice_date date := COALESCE((_payload->>'invoice_date')::date, CURRENT_DATE);
  v_issued_at timestamptz := COALESCE((_payload->>'invoice_issued_at')::timestamptz, now());
  v_gross numeric := COALESCE((_payload->>'gross_total')::numeric, 0);
  v_net numeric := COALESCE((_payload->>'net_total')::numeric, v_gross);
  v_tax numeric := COALESCE((_payload->>'tax_payable')::numeric, 0);
  v_signature text := trim(COALESCE(_payload->>'digital_signature_sha1_b64', ''));
  v_hash_control text := trim(COALESCE(_payload->>'hash_control', ''));
  v_plaintext text := COALESCE(_payload->>'agt_signing_plaintext', '');
  v_doc_hash text := COALESCE(_payload->>'document_hash', '');
  v_prev_hash text := COALESCE(_payload->>'previous_document_hash', '');
  v_qr text := COALESCE(_payload->>'qr_code_payload', '');
  v_series record;
  v_invoice_id uuid;
  v_row public.invoices%ROWTYPE;
BEGIN
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'school_id obrigatório';
  END IF;

  IF v_doc_type NOT IN ('FT', 'FR', 'NC', 'ND', 'RC', 'PF', 'RE') THEN
    RAISE EXCEPTION 'doc_type inválido: %', v_doc_type;
  END IF;

  IF v_doc_number IS NULL OR v_doc_number < 1 THEN
    RAISE EXCEPTION 'doc_number inválido';
  END IF;

  IF v_series_code = '' OR v_series_code = 'DEFAULT' OR v_series_code = 'EDK' THEN
    -- Preferir default do ano excepto se EDK legado já emitiu
    IF v_series_code = 'EDK' THEN
      SELECT * INTO v_series
      FROM public.fiscal_series fs
      WHERE fs.school_id = v_school_id
        AND fs.series_code = 'EDK'
        AND fs.document_type = v_doc_type
        AND fs.fiscal_year = v_fiscal_year;
      IF v_series.id IS NOT NULL AND v_series.documents_emitted_count > 0 THEN
        v_series_code := 'EDK';
      ELSE
        v_series_code := public.resolve_default_fiscal_series_code(v_school_id, v_doc_type, v_fiscal_year);
      END IF;
    ELSE
      v_series_code := public.resolve_default_fiscal_series_code(v_school_id, v_doc_type, v_fiscal_year);
    END IF;
  END IF;

  IF v_document_number = '' THEN
    v_document_number := public.format_fiscal_document_number(v_doc_type, v_series_code, v_doc_number);
  END IF;

  IF v_signature = '' OR length(v_signature) < 31 THEN
    RAISE EXCEPTION 'digital_signature_sha1_b64 em falta ou demasiado curta';
  END IF;

  IF v_hash_control = '' OR length(v_hash_control) < 4 THEN
    RAISE EXCEPTION 'hash_control em falta';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role'
     AND public.get_my_school() IS DISTINCT FROM v_school_id
     AND COALESCE(public.get_auth_role()::text, '') IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  SELECT * INTO v_series
  FROM public.fiscal_series fs
  WHERE fs.school_id = v_school_id
    AND fs.series_code = v_series_code
    AND fs.document_type = v_doc_type
    AND fs.fiscal_year = v_fiscal_year
  FOR UPDATE;

  IF v_series.id IS NULL THEN
    INSERT INTO public.fiscal_series (
      school_id, series_code, document_type, fiscal_year,
      starting_number, current_number, documents_emitted_count, last_hash,
      description, is_default, is_active, is_closed
    ) VALUES (
      v_school_id, v_series_code, v_doc_type, v_fiscal_year,
      1, v_doc_number, 1, '',
      CASE WHEN v_series_code = v_doc_type || v_fiscal_year::text THEN 'Série Padrão ' || v_fiscal_year::text ELSE NULL END,
      (v_series_code = v_doc_type || v_fiscal_year::text),
      true,
      false
    )
    RETURNING * INTO v_series;
  ELSE
    IF NOT v_series.is_active THEN
      RAISE EXCEPTION 'A série fiscal % encontra-se inativa.', v_series_code;
    END IF;
    IF v_series.is_closed THEN
      RAISE EXCEPTION 'A série fiscal % encontra-se encerrada.', v_series_code;
    END IF;

    IF v_series.current_number IS DISTINCT FROM v_doc_number THEN
      RAISE EXCEPTION
        'Número de série desalinhado: esperado %, recebido % (reserve a sequência antes de assinar).',
        v_series.current_number, v_doc_number;
    END IF;

    IF v_series.last_document_date IS NOT NULL AND v_invoice_date < v_series.last_document_date THEN
      RAISE EXCEPTION
        'Cronologia fiscal AGT violada: data (%) < último documento (%).',
        v_invoice_date, v_series.last_document_date;
    END IF;
  END IF;

  INSERT INTO public.invoices (
    school_id,
    payment_id,
    student_id,
    parent_profile_id,
    enrollment_fee_id,
    series,
    doc_number,
    document_number,
    doc_type,
    invoice_date,
    invoice_issued_at,
    gross_total,
    net_total,
    tax_payable,
    currency,
    cliente_nome,
    cliente_nif,
    line_description,
    exemption_code,
    exemption_reason,
    agt_signing_plaintext,
    digital_signature_sha1_b64,
    document_hash,
    previous_document_hash,
    hash_control,
    qr_code_payload,
    invoice_status,
    original_invoice_id,
    credit_reason,
    payment_method,
    payment_date,
    settlement_amount
  ) VALUES (
    v_school_id,
    NULLIF(_payload->>'payment_id', '')::uuid,
    NULLIF(_payload->>'student_id', '')::uuid,
    NULLIF(_payload->>'parent_profile_id', '')::uuid,
    NULLIF(_payload->>'enrollment_fee_id', '')::uuid,
    v_series_code,
    v_doc_number,
    v_document_number,
    v_doc_type,
    v_invoice_date,
    v_issued_at,
    v_gross,
    v_net,
    v_tax,
    COALESCE(NULLIF(_payload->>'currency', ''), 'AOA'),
    COALESCE(NULLIF(_payload->>'cliente_nome', ''), 'Consumidor Final'),
    COALESCE(NULLIF(_payload->>'cliente_nif', ''), '999999999'),
    COALESCE(_payload->>'line_description', 'Serviços escolares'),
    COALESCE(_payload->>'exemption_code', 'M11'),
    COALESCE(_payload->>'exemption_reason', 'Isenção no domínio da educação'),
    v_plaintext,
    v_signature,
    NULLIF(v_doc_hash, ''),
    NULLIF(v_prev_hash, ''),
    v_hash_control,
    NULLIF(v_qr, ''),
    COALESCE(NULLIF(_payload->>'invoice_status', ''), 'N'),
    NULLIF(_payload->>'original_invoice_id', '')::uuid,
    NULLIF(_payload->>'credit_reason', ''),
    NULLIF(_payload->>'payment_method', ''),
    NULLIF(_payload->>'payment_date', '')::date,
    CASE
      WHEN (_payload ? 'settlement_amount') AND NULLIF(_payload->>'settlement_amount', '') IS NOT NULL
        THEN (_payload->>'settlement_amount')::numeric
      WHEN v_doc_type IN ('FR', 'RC', 'RE') THEN v_gross
      ELSE NULL
    END
  )
  RETURNING * INTO v_row;

  v_invoice_id := v_row.id;

  UPDATE public.fiscal_series fs
  SET last_hash = v_signature,
      last_document_date = v_invoice_date,
      updated_at = now()
  WHERE fs.id = v_series.id;

  IF NULLIF(_payload->>'payment_id', '') IS NOT NULL THEN
    UPDATE public.payments
    SET invoice_id = v_invoice_id
    WHERE id = (_payload->>'payment_id')::uuid
      AND school_id = v_school_id;
  END IF;

  IF v_doc_type = 'RE' AND NULLIF(_payload->>'original_invoice_id', '') IS NOT NULL THEN
    UPDATE public.invoices
    SET credit_status = 'FULLY_CREDITED',
        credited_amount = COALESCE(gross_total, 0),
        credit_reason = COALESCE(NULLIF(_payload->>'credit_reason', ''), 'Estorno RE')
    WHERE id = (_payload->>'original_invoice_id')::uuid;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'invoice_id', v_invoice_id,
    'document_number', v_row.document_number,
    'doc_type', v_row.doc_type,
    'series', v_series_code,
    'doc_number', v_doc_number,
    'invoice_date', v_invoice_date,
    'gross_total', v_gross,
    'net_total', v_net,
    'tax_payable', v_tax,
    'hash_control', v_hash_control,
    'digital_signature_sha1_b64', v_signature,
    'agt_signing_plaintext', v_plaintext,
    'previous_document_hash', NULLIF(v_prev_hash, ''),
    'qr_code_payload', NULLIF(v_qr, ''),
    'invoice_status', COALESCE(v_row.invoice_status, 'N')
  );
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Documento fiscal duplicado (série/número ou payment_id).';
END;
$fn$;

REVOKE ALL ON FUNCTION public.emit_fiscal_document_atomic(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.emit_fiscal_document_atomic(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.emit_fiscal_document_atomic(jsonb) TO service_role;

-- ─── 8. Reserva AGT FE v2 — formato inteligente ─────────────────────────────

CREATE OR REPLACE FUNCTION public.billing_reserve_agt_series_next_number(
  _school_id UUID,
  _doc_type TEXT,
  _fiscal_year INTEGER,
  _document_date DATE
)
RETURNS TABLE (
  series_id UUID,
  series_code TEXT,
  doc_number INTEGER,
  document_number_full TEXT,
  previous_document_hash TEXT,
  last_document_date DATE,
  agt_series_code TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_series public.fiscal_series%ROWTYPE;
  v_next INTEGER;
  v_code TEXT;
  v_type TEXT := upper(trim(_doc_type));
BEGIN
  -- Preferir série default com agt_series_code; senão a mais recente activa
  SELECT * INTO v_series
  FROM public.fiscal_series fs
  WHERE fs.school_id = _school_id
    AND fs.document_type = v_type
    AND fs.fiscal_year = _fiscal_year
    AND fs.is_active = true
    AND fs.is_closed = false
    AND fs.agt_series_code IS NOT NULL
  ORDER BY fs.is_default DESC, fs.created_at DESC
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nenhuma série AGT activa para %/% — execute solicitarSerie primeiro.',
      v_type, _fiscal_year;
  END IF;

  v_next := v_series.current_number + 1;

  IF v_series.agt_last_document_no IS NOT NULL
     AND v_series.agt_last_document_no ~ '^[0-9]+$'
     AND v_next > v_series.agt_last_document_no::BIGINT THEN
    RAISE EXCEPTION 'Limite AGT da série % esgotado (lastDocumentNo=%).',
      v_series.agt_series_code, v_series.agt_last_document_no;
  END IF;

  UPDATE public.fiscal_series
  SET current_number = v_next,
      documents_emitted_count = documents_emitted_count + 1,
      last_document_date = _document_date,
      last_document_created = v_next,
      updated_at = now()
  WHERE id = v_series.id;

  v_code := COALESCE(v_series.agt_series_code, v_series.series_code);

  series_id := v_series.id;
  series_code := v_code;
  doc_number := v_next;
  document_number_full := public.format_fiscal_document_number(v_type, v_code, v_next);
  previous_document_hash := COALESCE(v_series.last_hash, '');
  last_document_date := v_series.last_document_date;
  agt_series_code := v_series.agt_series_code;
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION public.billing_reserve_agt_series_next_number(UUID, TEXT, INTEGER, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.billing_reserve_agt_series_next_number(UUID, TEXT, INTEGER, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.billing_reserve_agt_series_next_number(UUID, TEXT, INTEGER, DATE) TO service_role;

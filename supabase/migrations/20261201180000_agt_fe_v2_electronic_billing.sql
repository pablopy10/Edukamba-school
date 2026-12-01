-- ============================================================================
-- AGT FATURAÇÃO ELECTRÓNICA v2.0 — schema, chaves por escola, submissões
-- ============================================================================

-- ─── 1. SCHOOLS: adesão FE + chave do contribuinte (encriptada) ─────────────
ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS agt_fe_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS agt_establishment_number TEXT NOT NULL DEFAULT 'SEDE',
  ADD COLUMN IF NOT EXISTS agt_eac_code TEXT,
  ADD COLUMN IF NOT EXISTS agt_public_key TEXT,
  ADD COLUMN IF NOT EXISTS agt_encrypted_private_key TEXT,
  ADD COLUMN IF NOT EXISTS agt_key_iv TEXT,
  ADD COLUMN IF NOT EXISTS agt_key_uploaded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS agt_fe_environment TEXT NOT NULL DEFAULT 'homologation';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'schools_agt_fe_environment_check'
  ) THEN
    ALTER TABLE public.schools
      ADD CONSTRAINT schools_agt_fe_environment_check
      CHECK (agt_fe_environment IN ('homologation', 'production'));
  END IF;
END $$;

COMMENT ON COLUMN public.schools.agt_encrypted_private_key IS
  'Chave privada RSA (≥2048) do contribuinte (Portal AGT), AES-256-GCM com AGT_SCHOOL_KEY_SECRET.';
COMMENT ON COLUMN public.schools.agt_public_key IS
  'Chave pública PEM registada no Portal do Contribuinte AGT.';

-- ─── 2. FISCAL_SERIES: campos oficiais AGT ──────────────────────────────────
ALTER TABLE public.fiscal_series
  ADD COLUMN IF NOT EXISTS agt_series_code TEXT,
  ADD COLUMN IF NOT EXISTS agt_authorized_quantity BIGINT,
  ADD COLUMN IF NOT EXISTS agt_first_document_no TEXT,
  ADD COLUMN IF NOT EXISTS agt_last_document_no TEXT,
  ADD COLUMN IF NOT EXISTS agt_series_contingency TEXT NOT NULL DEFAULT 'N',
  ADD COLUMN IF NOT EXISTS agt_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS agt_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_document_created INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_series_agt_contingency_check'
  ) THEN
    ALTER TABLE public.fiscal_series
      ADD CONSTRAINT fiscal_series_agt_contingency_check
      CHECK (agt_series_contingency IN ('N', 'C'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fiscal_series_agt_code_school
  ON public.fiscal_series (school_id, agt_series_code)
  WHERE agt_series_code IS NOT NULL;

-- ─── 3. INVOICE_LINES: operationType AGT v2 ─────────────────────────────────
ALTER TABLE public.invoice_lines
  ADD COLUMN IF NOT EXISTS operation_type TEXT NOT NULL DEFAULT 'SE';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoice_lines_operation_type_check'
  ) THEN
    ALTER TABLE public.invoice_lines
      ADD CONSTRAINT invoice_lines_operation_type_check
      CHECK (operation_type IN (
        'SE', 'SS', 'STP', 'SR', 'SIF', 'SHS', 'ST', 'SG', 'TB', 'AS', 'QT', 'RD'
      ));
  END IF;
END $$;

-- ─── 4. INVOICES: sincronização FE v2 ───────────────────────────────────────
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS agt_sync_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
  ADD COLUMN IF NOT EXISTS agt_request_id TEXT,
  ADD COLUMN IF NOT EXISTS agt_submission_uuid TEXT,
  ADD COLUMN IF NOT EXISTS agt_document_status TEXT,
  ADD COLUMN IF NOT EXISTS agt_validation_status TEXT,
  ADD COLUMN IF NOT EXISTS agt_jws_document_signature TEXT,
  ADD COLUMN IF NOT EXISTS agt_error_list JSONB,
  ADD COLUMN IF NOT EXISTS agt_rejected_document_no TEXT,
  ADD COLUMN IF NOT EXISTS agt_submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS agt_validated_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoices_agt_sync_status_check'
  ) THEN
    ALTER TABLE public.invoices
      ADD CONSTRAINT invoices_agt_sync_status_check
      CHECK (agt_sync_status IN (
        'LOCAL_ONLY',
        'PENDING_SUBMIT',
        'SUBMITTED_PENDING',
        'VALIDATED',
        'VALIDATED_PENALTY',
        'INVALID',
        'CORRECTING'
      ));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_invoices_agt_sync_pending
  ON public.invoices (school_id, agt_sync_status)
  WHERE agt_sync_status IN ('PENDING_SUBMIT', 'SUBMITTED_PENDING', 'CORRECTING');

CREATE INDEX IF NOT EXISTS idx_invoices_agt_request_id
  ON public.invoices (agt_request_id)
  WHERE agt_request_id IS NOT NULL;

-- Permitir backfill de campos AGT no trigger de imutabilidade (já permite hash vazio)
CREATE OR REPLACE FUNCTION public.prevent_fiscal_invoice_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_had_signature boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Documentos fiscais emitidos JAMAIS podem ser eliminados (Decreto Presidencial 292/18).';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_had_signature :=
      COALESCE(NULLIF(btrim(OLD.digital_signature_sha1_b64), ''), '') <> ''
      OR COALESCE(NULLIF(btrim(OLD.document_hash), ''), '') <> ''
      OR COALESCE(NULLIF(btrim(OLD.agt_jws_document_signature), ''), '') <> '';

    IF OLD.gross_total IS DISTINCT FROM NEW.gross_total
       OR OLD.net_total IS DISTINCT FROM NEW.net_total
       OR OLD.tax_payable IS DISTINCT FROM NEW.tax_payable
       OR OLD.invoice_date IS DISTINCT FROM NEW.invoice_date
       OR OLD.document_number IS DISTINCT FROM NEW.document_number
       OR OLD.doc_number IS DISTINCT FROM NEW.doc_number
       OR OLD.series IS DISTINCT FROM NEW.series
       OR OLD.cliente_nif IS DISTINCT FROM NEW.cliente_nif
       OR OLD.order_reference_pp IS DISTINCT FROM NEW.order_reference_pp
       OR (OLD.referenced_invoice_id IS NOT NULL AND OLD.referenced_invoice_id IS DISTINCT FROM NEW.referenced_invoice_id)
       OR (OLD.original_invoice_id IS NOT NULL AND OLD.original_invoice_id IS DISTINCT FROM NEW.original_invoice_id) THEN
      RAISE EXCEPTION 'Documentos fiscais emitidos são imutáveis. Valores, numeração, dados do adquirente e assinaturas não podem ser alterados.';
    END IF;

    -- Assinatura legada / JWS: só backfill se ainda vazia
    IF v_had_signature THEN
      IF (OLD.digital_signature_sha1_b64 IS DISTINCT FROM NEW.digital_signature_sha1_b64
          AND COALESCE(NULLIF(btrim(OLD.digital_signature_sha1_b64), ''), '') <> '')
         OR (OLD.agt_signing_plaintext IS DISTINCT FROM NEW.agt_signing_plaintext
          AND COALESCE(NULLIF(btrim(OLD.agt_signing_plaintext), ''), '') <> '')
         OR (OLD.document_hash IS DISTINCT FROM NEW.document_hash
          AND COALESCE(NULLIF(btrim(OLD.document_hash), ''), '') <> '')
         OR (OLD.agt_jws_document_signature IS DISTINCT FROM NEW.agt_jws_document_signature
          AND COALESCE(NULLIF(btrim(OLD.agt_jws_document_signature), ''), '') <> '') THEN
        RAISE EXCEPTION 'Documentos fiscais emitidos são imutáveis. Valores, numeração, dados do adquirente e assinaturas não podem ser alterados.';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$fn$;

-- ─── 5. AGT_SUBMISSIONS: lotes enviados à API ───────────────────────────────
CREATE TABLE IF NOT EXISTS public.agt_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  schema_version TEXT NOT NULL DEFAULT '2.0',
  submission_uuid UUID NOT NULL,
  request_id TEXT,
  tax_registration_number TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  response JSONB,
  result_code INTEGER,
  status TEXT NOT NULL DEFAULT 'PENDING',
  error_list JSONB,
  invoice_ids UUID[] NOT NULL DEFAULT '{}',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_poll_at TIMESTAMPTZ,
  last_polled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT agt_submissions_status_check CHECK (status IN (
    'PENDING', 'ACCEPTED', 'PROCESSING', 'COMPLETED', 'FAILED', 'RATE_LIMITED'
  )),
  CONSTRAINT agt_submissions_submission_uuid_unique UNIQUE (submission_uuid)
);

CREATE INDEX IF NOT EXISTS idx_agt_submissions_poll
  ON public.agt_submissions (status, next_poll_at)
  WHERE status IN ('PENDING', 'PROCESSING', 'RATE_LIMITED', 'ACCEPTED');

CREATE INDEX IF NOT EXISTS idx_agt_submissions_school
  ON public.agt_submissions (school_id, created_at DESC);

ALTER TABLE public.agt_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read agt_submissions" ON public.agt_submissions;
CREATE POLICY "Staff read agt_submissions"
ON public.agt_submissions FOR SELECT TO authenticated
USING (
  school_id = public.get_my_school()
  OR public.get_auth_role()::text = 'SUPER_ADMIN'
);

DROP POLICY IF EXISTS "Staff insert agt_submissions" ON public.agt_submissions;
CREATE POLICY "Staff insert agt_submissions"
ON public.agt_submissions FOR INSERT TO authenticated
WITH CHECK (
  school_id = public.get_my_school()
  AND public.get_auth_role() IN (
    'ADMIN'::public.user_role,
    'SUPER_ADMIN'::public.user_role,
    'DIRECTOR'::public.user_role,
    'TREASURER'::public.user_role
  )
);

-- ─── 6. RPC: reserva atómica com série AGT oficial ──────────────────────────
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
BEGIN
  SELECT * INTO v_series
  FROM public.fiscal_series fs
  WHERE fs.school_id = _school_id
    AND fs.document_type = upper(_doc_type)
    AND fs.fiscal_year = _fiscal_year
    AND fs.is_active = true
    AND fs.is_closed = false
    AND fs.agt_series_code IS NOT NULL
  ORDER BY fs.created_at DESC
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nenhuma série AGT activa para %/% — execute solicitarSerie primeiro.',
      upper(_doc_type), _fiscal_year;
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
  -- Formato FE v2: "{Tipo} {seriesCode}/{Sequencia}"
  document_number_full := upper(_doc_type) || ' ' || v_code || '/' || v_next::TEXT;
  previous_document_hash := COALESCE(v_series.last_hash, '');
  last_document_date := v_series.last_document_date;
  agt_series_code := v_series.agt_series_code;
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION public.billing_reserve_agt_series_next_number(UUID, TEXT, INTEGER, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.billing_reserve_agt_series_next_number(UUID, TEXT, INTEGER, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.billing_reserve_agt_series_next_number(UUID, TEXT, INTEGER, DATE) TO service_role;

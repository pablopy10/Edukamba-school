-- FA (Fatura de Adiantamento), crédito do aluno, excesso no pagamento.
-- Reutiliza original_invoice_id / credit_reason / credited_amount (não cria origin_*).

-- ─── 1. Alargar tipos de documento (FA) ─────────────────────────────────────

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_doc_type_check;
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_doc_type_check
  CHECK (doc_type IN ('FT', 'FR', 'RC', 'NC', 'ND', 'PF', 'PP', 'RE', 'FA'));

ALTER TABLE public.fiscal_series DROP CONSTRAINT IF EXISTS fiscal_series_document_type_check;
ALTER TABLE public.fiscal_series DROP CONSTRAINT IF EXISTS fiscal_series_doc_type_check;
DO $$
BEGIN
  ALTER TABLE public.fiscal_series
    ADD CONSTRAINT fiscal_series_document_type_check
    CHECK (document_type IN ('FT', 'FR', 'NC', 'ND', 'RC', 'PF', 'RE', 'FA'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

COMMENT ON COLUMN public.invoices.doc_type IS
  'FT=Fatura, FR=Fatura-Recibo, RC=Recibo, NC=Nota de Crédito, ND=Nota de Débito, PF/PP=Proforma, RE=Recibo de Estorno, FA=Fatura de Adiantamento';

-- ─── 2. Campos de excesso / FA no pagamento e fatura ────────────────────────

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS change_returned NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS excess_handled_as TEXT,
  ADD COLUMN IF NOT EXISTS advance_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL;

DO $$
BEGIN
  ALTER TABLE public.payments
    ADD CONSTRAINT payments_excess_handled_as_check
    CHECK (excess_handled_as IS NULL OR excess_handled_as IN ('change', 'advance'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS change_returned NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS excess_handled_as TEXT,
  ADD COLUMN IF NOT EXISTS advance_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL;

DO $$
BEGIN
  ALTER TABLE public.invoices
    ADD CONSTRAINT invoices_excess_handled_as_check
    CHECK (excess_handled_as IS NULL OR excess_handled_as IN ('change', 'advance'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── 3. Saldo de crédito do aluno + ledger ──────────────────────────────────

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS credit_balance NUMERIC(12, 2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.students.credit_balance IS
  'Saldo de adiantamentos/créditos (FA, NC) disponível para abater em propinas futuras.';

CREATE TABLE IF NOT EXISTS public.student_credit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  guardian_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL CHECK (reason IN (
    'advance_fa', 'credit_note', 'apply_to_invoice', 'refund', 'adjustment'
  )),
  source_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  applied_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_credit_ledger_student_idx
  ON public.student_credit_ledger (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS student_credit_ledger_school_idx
  ON public.student_credit_ledger (school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS student_credit_ledger_source_inv_idx
  ON public.student_credit_ledger (source_invoice_id)
  WHERE source_invoice_id IS NOT NULL;

ALTER TABLE public.student_credit_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage student credit ledger" ON public.student_credit_ledger;
CREATE POLICY "School manage student credit ledger"
ON public.student_credit_ledger FOR ALL TO authenticated
USING (school_id = public.get_my_school() OR public.get_auth_role()::text = 'SUPER_ADMIN')
WITH CHECK (school_id = public.get_my_school() OR public.get_auth_role()::text = 'SUPER_ADMIN');

DROP POLICY IF EXISTS "Parents read own student credit ledger" ON public.student_credit_ledger;
CREATE POLICY "Parents read own student credit ledger"
ON public.student_credit_ledger FOR SELECT TO authenticated
USING (
  student_id IN (
    SELECT s.id FROM public.students s
    WHERE s.parent_id = auth.uid()
  )
  OR guardian_id = auth.uid()
);

-- Trigger: manter students.credit_balance sincronizado
CREATE OR REPLACE FUNCTION public.sync_student_credit_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_student uuid;
  v_delta numeric;
BEGIN
  v_student := COALESCE(NEW.student_id, OLD.student_id);
  IF TG_OP = 'INSERT' THEN
    v_delta := CASE WHEN NEW.direction = 'credit' THEN NEW.amount ELSE -NEW.amount END;
    UPDATE public.students
    SET credit_balance = GREATEST(0, ROUND((COALESCE(credit_balance, 0) + v_delta)::numeric, 2))
    WHERE id = v_student;
  ELSIF TG_OP = 'DELETE' THEN
    v_delta := CASE WHEN OLD.direction = 'credit' THEN -OLD.amount ELSE OLD.amount END;
    UPDATE public.students
    SET credit_balance = GREATEST(0, ROUND((COALESCE(credit_balance, 0) + v_delta)::numeric, 2))
    WHERE id = v_student;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Reverter old + aplicar new
    v_delta := CASE WHEN OLD.direction = 'credit' THEN -OLD.amount ELSE OLD.amount END;
    v_delta := v_delta + CASE WHEN NEW.direction = 'credit' THEN NEW.amount ELSE -NEW.amount END;
    UPDATE public.students
    SET credit_balance = GREATEST(0, ROUND((COALESCE(credit_balance, 0) + v_delta)::numeric, 2))
    WHERE id = COALESCE(NEW.student_id, OLD.student_id);
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$fn$;

DROP TRIGGER IF EXISTS trg_sync_student_credit_balance ON public.student_credit_ledger;
CREATE TRIGGER trg_sync_student_credit_balance
AFTER INSERT OR UPDATE OR DELETE ON public.student_credit_ledger
FOR EACH ROW EXECUTE FUNCTION public.sync_student_credit_balance();

-- Helper RPC: lançar movimento de crédito/débito
CREATE OR REPLACE FUNCTION public.post_student_credit(
  _school_id uuid,
  _student_id uuid,
  _direction text,
  _amount numeric,
  _reason text,
  _guardian_id uuid DEFAULT NULL,
  _source_invoice_id uuid DEFAULT NULL,
  _applied_invoice_id uuid DEFAULT NULL,
  _notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_id uuid;
  v_bal numeric;
BEGIN
  IF _school_id IS NULL OR _student_id IS NULL THEN
    RAISE EXCEPTION 'school_id e student_id obrigatórios';
  END IF;
  IF _direction NOT IN ('credit', 'debit') THEN
    RAISE EXCEPTION 'direction inválida';
  END IF;
  IF _amount IS NULL OR _amount <= 0 THEN
    RAISE EXCEPTION 'amount deve ser > 0';
  END IF;
  IF _reason NOT IN ('advance_fa', 'credit_note', 'apply_to_invoice', 'refund', 'adjustment') THEN
    RAISE EXCEPTION 'reason inválido';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role'
     AND public.get_my_school() IS DISTINCT FROM _school_id
     AND COALESCE(public.get_auth_role()::text, '') IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  IF _direction = 'debit' THEN
    SELECT COALESCE(credit_balance, 0) INTO v_bal
    FROM public.students WHERE id = _student_id FOR UPDATE;
    IF v_bal < _amount - 0.01 THEN
      RAISE EXCEPTION 'Saldo de crédito insuficiente (% disponível, % pedido).', v_bal, _amount;
    END IF;
  END IF;

  INSERT INTO public.student_credit_ledger (
    school_id, student_id, guardian_id, direction, amount, reason,
    source_invoice_id, applied_invoice_id, notes, created_by
  ) VALUES (
    _school_id, _student_id, _guardian_id, _direction, ROUND(_amount::numeric, 2), _reason,
    _source_invoice_id, _applied_invoice_id, _notes, auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.post_student_credit(uuid, uuid, text, numeric, text, uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_student_credit(uuid, uuid, text, numeric, text, uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_student_credit(uuid, uuid, text, numeric, text, uuid, uuid, uuid, text) TO service_role;

-- ─── 4. ensure_default_fiscal_series inclui FA ───────────────────────────────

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
  v_types text[] := ARRAY['FT', 'FR', 'RC', 'NC', 'ND', 'RE', 'FA'];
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

-- ─── 5. create_fiscal_series — allow FA ─────────────────────────────────────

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

  IF v_type NOT IN ('FT', 'FR', 'NC', 'ND', 'RC', 'PF', 'RE', 'FA') THEN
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
    _description, COALESCE(_set_default, false), true, false
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.create_fiscal_series(uuid, text, text, integer, text, boolean, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_fiscal_series(uuid, text, text, integer, text, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_fiscal_series(uuid, text, text, integer, text, boolean, integer) TO service_role;

-- ─── 6. emit_fiscal_document_atomic — allow FA ──────────────────────────────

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

  IF v_doc_type NOT IN ('FT', 'FR', 'NC', 'ND', 'RC', 'PF', 'RE', 'FA') THEN
    RAISE EXCEPTION 'doc_type inválido: %', v_doc_type;
  END IF;

  IF v_doc_number IS NULL OR v_doc_number < 1 THEN
    RAISE EXCEPTION 'doc_number inválido';
  END IF;

  IF v_series_code = '' OR v_series_code = 'DEFAULT' OR v_series_code = 'EDK' THEN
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
    settlement_amount,
    change_returned,
    excess_handled_as,
    advance_invoice_id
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
      WHEN v_doc_type IN ('FR', 'RC', 'RE', 'FA') THEN v_gross
      ELSE NULL
    END,
    COALESCE((_payload->>'change_returned')::numeric, 0),
    NULLIF(_payload->>'excess_handled_as', ''),
    NULLIF(_payload->>'advance_invoice_id', '')::uuid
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

-- Bloquear UPDATE/DELETE de documentos fiscais já emitidos/assinados (excepto service_role)
CREATE OR REPLACE FUNCTION public.prevent_fiscal_invoice_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- Permitir apenas actualizações de sync AGT / credit_status / credited_amount / pdf_url
  IF TG_OP = 'UPDATE' THEN
    IF OLD.digital_signature_sha1_b64 IS NOT NULL
       AND NULLIF(trim(OLD.digital_signature_sha1_b64), '') IS NOT NULL THEN
      IF NEW.doc_type IS DISTINCT FROM OLD.doc_type
         OR NEW.document_number IS DISTINCT FROM OLD.document_number
         OR NEW.doc_number IS DISTINCT FROM OLD.doc_number
         OR NEW.series IS DISTINCT FROM OLD.series
         OR NEW.gross_total IS DISTINCT FROM OLD.gross_total
         OR NEW.net_total IS DISTINCT FROM OLD.net_total
         OR NEW.tax_payable IS DISTINCT FROM OLD.tax_payable
         OR NEW.cliente_nome IS DISTINCT FROM OLD.cliente_nome
         OR NEW.cliente_nif IS DISTINCT FROM OLD.cliente_nif
         OR NEW.line_description IS DISTINCT FROM OLD.line_description
         OR NEW.digital_signature_sha1_b64 IS DISTINCT FROM OLD.digital_signature_sha1_b64
         OR NEW.hash_control IS DISTINCT FROM OLD.hash_control
         OR NEW.agt_signing_plaintext IS DISTINCT FROM OLD.agt_signing_plaintext THEN
        RAISE EXCEPTION 'Documento fiscal emitido/assinado não pode ser editado. Use Nota de Crédito (NC) ou Estorno (RE).';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.digital_signature_sha1_b64 IS NOT NULL
       AND NULLIF(trim(OLD.digital_signature_sha1_b64), '') IS NOT NULL THEN
      RAISE EXCEPTION 'Documento fiscal emitido/assinado não pode ser apagado. Use Nota de Crédito (NC) ou Estorno (RE).';
    END IF;
    RETURN OLD;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$fn$;

DROP TRIGGER IF EXISTS trg_prevent_fiscal_invoice_mutation ON public.invoices;
CREATE TRIGGER trg_prevent_fiscal_invoice_mutation
BEFORE UPDATE OR DELETE ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.prevent_fiscal_invoice_mutation();

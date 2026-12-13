-- Tesouraria AGT gaps: RE, POS, bolsas, juros, régua, acordos, fecho de caixa.

-- ─── 1. RE + séries POS ────────────────────────────────────────────────────

ALTER TABLE public.fiscal_series DROP CONSTRAINT IF EXISTS fiscal_series_document_type_check;
DO $$
BEGIN
  ALTER TABLE public.fiscal_series
    ADD CONSTRAINT fiscal_series_document_type_check
    CHECK (document_type IN ('FT','FR','NC','ND','RC','PF','RE'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Widen allow-list on atomic emit (preserve body; only doc_type check changes)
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
  v_series_code text := upper(trim(COALESCE(_payload->>'series_code', 'EDK')));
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

  IF v_document_number = '' THEN
    v_document_number := v_doc_type || ' ' || v_series_code || '/' || v_doc_number;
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
      starting_number, current_number, documents_emitted_count, last_hash
    ) VALUES (
      v_school_id, v_series_code, v_doc_type, v_fiscal_year,
      1, v_doc_number, 1, ''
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

  -- Mark original as reversed when RE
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

CREATE TABLE IF NOT EXISTS public.pos_terminals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  series_code text NOT NULL DEFAULT 'EDK',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, code)
);

ALTER TABLE public.pos_terminals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "School manage pos terminals" ON public.pos_terminals;
CREATE POLICY "School manage pos terminals"
ON public.pos_terminals FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS pos_terminal_id uuid REFERENCES public.pos_terminals(id) ON DELETE SET NULL;

-- ─── 2. Trava FR sobre FT aberta ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.has_open_ft_for_payment(p_payment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.invoices i
    WHERE i.payment_id = p_payment_id
      AND upper(COALESCE(i.doc_type, split_part(i.document_number, ' ', 1))) = 'FT'
      AND COALESCE(i.invoice_status, 'N') NOT IN ('A')
      AND COALESCE(i.credit_status, 'NONE') NOT IN ('FULLY_CREDITED')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_open_ft_for_student_fee(p_student_fee_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.payments p
    JOIN public.invoices i ON i.payment_id = p.id
    WHERE p.student_fee_id = p_student_fee_id
      AND upper(COALESCE(i.doc_type, split_part(i.document_number, ' ', 1))) = 'FT'
      AND COALESCE(i.invoice_status, 'N') NOT IN ('A')
      AND COALESCE(i.credit_status, 'NONE') NOT IN ('FULLY_CREDITED')
  );
$$;

GRANT EXECUTE ON FUNCTION public.has_open_ft_for_payment(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_open_ft_for_student_fee(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.block_fr_when_open_ft()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF upper(COALESCE(NEW.doc_type, '')) = 'FR'
     AND NEW.payment_id IS NOT NULL
     AND public.has_open_ft_for_payment(NEW.payment_id) THEN
    RAISE EXCEPTION 'Não é permitido emitir FR enquanto existir FT aberta para o mesmo pagamento. Emita RC ou NC/RE.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_fr_open_ft ON public.invoices;
CREATE TRIGGER trg_block_fr_open_ft
BEFORE INSERT ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.block_fr_when_open_ft();

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS fiscal_require_nc_or_re_after_submit boolean NOT NULL DEFAULT true;

-- ─── 3. Bolsas + pronto pagamento + juros mora ─────────────────────────────

CREATE TABLE IF NOT EXISTS public.scholarships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  name text NOT NULL,
  discount_type text NOT NULL DEFAULT 'percent'
    CHECK (discount_type IN ('percent', 'fixed', 'full')),
  discount_value numeric(14,2) NOT NULL DEFAULT 100,
  applies_to text NOT NULL DEFAULT 'tuition'
    CHECK (applies_to IN ('tuition', 'enrollment', 'all')),
  start_date date,
  end_date date,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS scholarships_student_idx ON public.scholarships (student_id);

ALTER TABLE public.scholarships ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "School manage scholarships" ON public.scholarships;
CREATE POLICY "School manage scholarships"
ON public.scholarships FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS early_payment_discount_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS early_payment_discount_percent numeric(5,2) NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS early_payment_days_before integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS daily_interest_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS daily_interest_rate_percent numeric(8,4) NOT NULL DEFAULT 0.1;

ALTER TABLE public.student_fees
  ADD COLUMN IF NOT EXISTS interest_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS interest_applied_at timestamptz;

CREATE OR REPLACE FUNCTION public.apply_daily_interest_fees()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _updated int := 0;
  _r record;
  _days int;
  _interest numeric;
BEGIN
  FOR _r IN
    SELECT sf.id, sf.amount_due, sf.due_date, sf.interest_amount, s.daily_interest_rate_percent
    FROM public.student_fees sf
    JOIN public.students st ON st.id = sf.student_id
    JOIN public.schools s ON s.id = st.school_id
    WHERE COALESCE(sf.is_paid, false) = false
      AND s.daily_interest_enabled = true
      AND sf.due_date < CURRENT_DATE
      AND s.daily_interest_rate_percent > 0
  LOOP
    _days := (CURRENT_DATE - _r.due_date);
    _interest := round((_r.amount_due * (_r.daily_interest_rate_percent / 100.0) * _days)::numeric, 2);
    IF _interest > COALESCE(_r.interest_amount, 0) THEN
      UPDATE public.student_fees
      SET interest_amount = _interest, interest_applied_at = now()
      WHERE id = _r.id;
      _updated := _updated + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('updated', _updated);
END;
$$;

GRANT EXECUTE ON FUNCTION public.apply_daily_interest_fees() TO authenticated, service_role;

-- ─── 4. POS splits (payment_tenders) ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.payment_tenders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  method text NOT NULL
    CHECK (method IN ('numerario', 'tpa', 'transferencia', 'multicaixa', 'outro')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_tenders_payment_idx ON public.payment_tenders (payment_id);

ALTER TABLE public.payment_tenders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "School manage payment tenders" ON public.payment_tenders;
CREATE POLICY "School manage payment tenders"
ON public.payment_tenders FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS is_pos_checkout boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pos_terminal_id uuid REFERENCES public.pos_terminals(id) ON DELETE SET NULL;

-- ─── 5. Régua + acordos ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.debt_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  title text NOT NULL,
  total_amount numeric(14,2) NOT NULL,
  installment_count integer NOT NULL DEFAULT 2 CHECK (installment_count >= 2),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('draft', 'active', 'completed', 'cancelled', 'defaulted')),
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.debt_agreement_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id uuid NOT NULL REFERENCES public.debt_agreements(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  installment_number integer NOT NULL,
  amount numeric(14,2) NOT NULL,
  due_date date NOT NULL,
  is_paid boolean NOT NULL DEFAULT false,
  paid_at timestamptz,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  UNIQUE (agreement_id, installment_number)
);

ALTER TABLE public.debt_agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debt_agreement_installments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage debt agreements" ON public.debt_agreements;
CREATE POLICY "School manage debt agreements"
ON public.debt_agreements FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

DROP POLICY IF EXISTS "School manage debt installments" ON public.debt_agreement_installments;
CREATE POLICY "School manage debt installments"
ON public.debt_agreement_installments FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

DROP POLICY IF EXISTS "Parents read own debt agreements" ON public.debt_agreements;
CREATE POLICY "Parents read own debt agreements"
ON public.debt_agreements FOR SELECT TO authenticated
USING (parent_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.collection_message_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  parent_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'push')),
  template_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

ALTER TABLE public.collection_message_outbox ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "School manage collection outbox" ON public.collection_message_outbox;
CREATE POLICY "School manage collection outbox"
ON public.collection_message_outbox FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

-- Fix order: create outbox BEFORE process_daily that references it — recreate reminders after table
CREATE OR REPLACE FUNCTION public.process_daily_payment_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Lembrete: propina vence em 5 dias',
    'A propina de ' || s.full_name || ' (' || to_char(sf.amount_due, 'FM999G999G999') || ' AOA) vence em 5 dias.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE + 5
    AND s.school_id IS NOT NULL;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Propina vence hoje',
    'A propina de ' || s.full_name || ' vence hoje. Regularize para evitar multas/juros.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE
    AND s.school_id IS NOT NULL;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Propina em atraso (7 dias)',
    'A propina de ' || s.full_name || ' está em atraso há 7 dias.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE - 7
    AND s.school_id IS NOT NULL;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id,
    'Propina em atraso grave (15 dias)',
    'A propina de ' || s.full_name || ' está em atraso há 15 dias. Contacte a secretaria para acordo.',
    '/propinas', 'pagamento', s.school_id
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(sf.is_paid, false) = false
    AND sf.due_date = CURRENT_DATE - 15
    AND s.school_id IS NOT NULL;

  INSERT INTO public.collection_message_outbox (school_id, student_id, parent_id, channel, template_key, payload)
  SELECT s.school_id, sf.student_id, s.parent_id, ch.channel,
    CASE
      WHEN sf.due_date = CURRENT_DATE + 5 THEN 'tuition_d_minus_5'
      WHEN sf.due_date = CURRENT_DATE THEN 'tuition_d0'
      WHEN sf.due_date = CURRENT_DATE - 7 THEN 'tuition_d_plus_7'
      ELSE 'tuition_d_plus_15'
    END,
    jsonb_build_object(
      'student_name', s.full_name,
      'amount_due', sf.amount_due,
      'due_date', sf.due_date,
      'late_fee_amount', COALESCE(sf.late_fee_amount, 0),
      'interest_amount', COALESCE(sf.interest_amount, 0)
    )
  FROM public.student_fees sf
  JOIN public.students s ON s.id = sf.student_id
  CROSS JOIN (VALUES ('whatsapp'), ('email')) AS ch(channel)
  WHERE COALESCE(sf.is_paid, false) = false
    AND s.school_id IS NOT NULL
    AND sf.due_date IN (CURRENT_DATE + 5, CURRENT_DATE, CURRENT_DATE - 7, CURRENT_DATE - 15)
    AND NOT EXISTS (
      SELECT 1 FROM public.collection_message_outbox o
      WHERE o.student_id = sf.student_id
        AND o.channel = ch.channel
        AND o.template_key = CASE
          WHEN sf.due_date = CURRENT_DATE + 5 THEN 'tuition_d_minus_5'
          WHEN sf.due_date = CURRENT_DATE THEN 'tuition_d0'
          WHEN sf.due_date = CURRENT_DATE - 7 THEN 'tuition_d_plus_7'
          ELSE 'tuition_d_plus_15'
        END
        AND o.created_at::date = CURRENT_DATE
    );

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id, 'Lembrete de Pagamento: ' || ef.fee_type,
    'O pagamento de ' || ef.fee_type || ' do educando ' || s.full_name || ' vence em 5 dias.',
    '/pagamentos', 'pagamento', ef.school_id
  FROM public.enrollment_fees ef
  JOIN public.students s ON s.id = ef.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(ef.is_paid, false) = false AND ef.due_date = CURRENT_DATE + 5;

  INSERT INTO public.notifications (recipient_id, title, description, link, category, school_id)
  SELECT p.id, 'Pagamento Vence Hoje: ' || ef.fee_type,
    'O pagamento de ' || ef.fee_type || ' do educando ' || s.full_name || ' vence hoje.',
    '/pagamentos', 'pagamento', ef.school_id
  FROM public.enrollment_fees ef
  JOIN public.students s ON s.id = ef.student_id
  JOIN public.profiles p ON p.id = s.parent_id
  WHERE COALESCE(ef.is_paid, false) = false AND ef.due_date = CURRENT_DATE;

  PERFORM public.apply_daily_interest_fees();
END;
$$;

-- ─── 6. Fecho de caixa ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.cash_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  pos_terminal_id uuid REFERENCES public.pos_terminals(id) ON DELETE SET NULL,
  opened_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  closed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  opening_float numeric(14,2) NOT NULL DEFAULT 0,
  expected_cash numeric(14,2),
  counted_cash numeric(14,2),
  expected_tpa numeric(14,2),
  counted_tpa numeric(14,2),
  expected_transfer numeric(14,2),
  counted_transfer numeric(14,2),
  variance_cash numeric(14,2),
  notes text,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open_per_school_terminal
  ON public.cash_sessions (school_id, (COALESCE(pos_terminal_id::text, 'none')))
  WHERE status = 'open';

ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "School manage cash sessions" ON public.cash_sessions;
CREATE POLICY "School manage cash sessions"
ON public.cash_sessions FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS cash_session_id uuid REFERENCES public.cash_sessions(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.close_cash_session(
  p_session_id uuid,
  p_counted_cash numeric,
  p_counted_tpa numeric DEFAULT 0,
  p_counted_transfer numeric DEFAULT 0,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _s public.cash_sessions%ROWTYPE;
  _exp_cash numeric := 0;
  _exp_tpa numeric := 0;
  _exp_tr numeric := 0;
BEGIN
  SELECT * INTO _s FROM public.cash_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sessão não encontrada'; END IF;
  IF _s.status <> 'open' THEN RAISE EXCEPTION 'Sessão já fechada'; END IF;
  IF _s.school_id IS DISTINCT FROM public.get_my_school()
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN lower(COALESCE(pt.method, pay.method, '')) IN ('numerario', 'cash', 'dinheiro') THEN COALESCE(pt.amount, pay.amount_paid) ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN lower(COALESCE(pt.method, pay.method, '')) = 'tpa' THEN COALESCE(pt.amount, pay.amount_paid) ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN lower(COALESCE(pt.method, pay.method, '')) IN ('transferencia', 'transferência', 'multicaixa') THEN COALESCE(pt.amount, pay.amount_paid) ELSE 0 END), 0)
  INTO _exp_cash, _exp_tpa, _exp_tr
  FROM public.payments pay
  LEFT JOIN public.payment_tenders pt ON pt.payment_id = pay.id
  WHERE pay.cash_session_id = p_session_id;

  _exp_cash := _exp_cash + COALESCE(_s.opening_float, 0);

  UPDATE public.cash_sessions SET
    status = 'closed',
    closed_at = now(),
    closed_by = auth.uid(),
    expected_cash = _exp_cash,
    expected_tpa = _exp_tpa,
    expected_transfer = _exp_tr,
    counted_cash = p_counted_cash,
    counted_tpa = p_counted_tpa,
    counted_transfer = p_counted_transfer,
    variance_cash = p_counted_cash - _exp_cash,
    notes = NULLIF(trim(COALESCE(p_notes, '')), '')
  WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'expected_cash', _exp_cash,
    'counted_cash', p_counted_cash,
    'variance_cash', p_counted_cash - _exp_cash,
    'expected_tpa', _exp_tpa,
    'expected_transfer', _exp_tr
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.close_cash_session(uuid, numeric, numeric, numeric, text)
  TO authenticated;

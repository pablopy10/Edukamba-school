-- ============================================================================
-- Emissão fiscal atómica AGT — lock pessimista na série + insert imutável
-- Fluxo esperado (Edge Function issue-fiscal-document):
--   1) billing_reserve_series_next_number  → número + previous_hash
--   2) Assinatura RSA-SHA1 no Edge (AGT_PRIVATE_KEY)
--   3) emit_fiscal_document_atomic         → INSERT invoices + UPDATE last_hash
-- ============================================================================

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

  IF v_doc_type NOT IN ('FT', 'FR', 'NC', 'ND', 'RC', 'PF') THEN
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

  -- Autorização: escola do utilizador ou service_role / SUPER_ADMIN
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND public.get_my_school() IS DISTINCT FROM v_school_id
     AND COALESCE(public.get_auth_role()::text, '') IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem acesso a esta escola';
  END IF;

  -- Lock pessimista na série (cria se não existir)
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

    -- O número deve ter sido reservado previamente (billing_reserve_series_next_number)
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
      WHEN v_doc_type IN ('FR', 'RC') THEN v_gross
      ELSE NULL
    END
  )
  RETURNING * INTO v_row;

  v_invoice_id := v_row.id;

  -- Atualizar encadeamento da série (hash + data)
  UPDATE public.fiscal_series fs
  SET last_hash = v_signature,
      last_document_date = v_invoice_date,
      updated_at = now()
  WHERE fs.id = v_series.id;

  -- Vincular pagamento → fatura (quando aplicável)
  IF NULLIF(_payload->>'payment_id', '') IS NOT NULL THEN
    UPDATE public.payments
    SET invoice_id = v_invoice_id
    WHERE id = (_payload->>'payment_id')::uuid
      AND school_id = v_school_id;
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

-- Garantir que a reserva de série também está disponível ao service_role (Edge)
GRANT EXECUTE ON FUNCTION public.billing_reserve_series_next_number(UUID, TEXT, TEXT, INTEGER, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_commit_series_emission(UUID, TEXT, TEXT, INTEGER, TEXT, DATE) TO service_role;

COMMENT ON FUNCTION public.emit_fiscal_document_atomic(jsonb) IS
  'Insere fatura assinada AGT e actualiza last_hash da série sob SELECT FOR UPDATE. Requer reserva prévia do número.';

-- Consulta pública de fatura para QR Code (/fatura/:id) — sem autenticação.
-- Devolve apenas campos necessários à visualização / redirect para o PDF.

CREATE OR REPLACE FUNCTION public.get_public_invoice(p_invoice_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_school record;
  v_student_name text;
BEGIN
  IF p_invoice_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    s.name,
    s.nif,
    s.address,
    s.logo_url,
    s.phone,
    s.email
  INTO v_school
  FROM public.schools s
  WHERE s.id = v_inv.school_id;

  SELECT st.full_name INTO v_student_name
  FROM public.students st
  WHERE st.id = v_inv.student_id;

  RETURN jsonb_build_object(
    'id', v_inv.id,
    'document_number', v_inv.document_number,
    'doc_type', COALESCE(v_inv.doc_type, CASE
      WHEN v_inv.document_number ILIKE 'FT%' THEN 'FT'
      WHEN v_inv.document_number ILIKE 'NC%' THEN 'NC'
      WHEN v_inv.document_number ILIKE 'ND%' THEN 'ND'
      WHEN v_inv.document_number ILIKE 'PF%' THEN 'PF'
      ELSE 'FR'
    END),
    'invoice_date', v_inv.invoice_date,
    'invoice_issued_at', v_inv.invoice_issued_at,
    'invoice_status', COALESCE(v_inv.invoice_status, 'N'),
    'cliente_nome', v_inv.cliente_nome,
    'cliente_nif', v_inv.cliente_nif,
    'gross_total', v_inv.gross_total,
    'net_total', v_inv.net_total,
    'tax_payable', v_inv.tax_payable,
    'currency', COALESCE(v_inv.currency, 'AOA'),
    'line_description', v_inv.line_description,
    'hash_control', v_inv.hash_control,
    'digital_signature_sha1_b64', v_inv.digital_signature_sha1_b64,
    'pdf_url', v_inv.pdf_url,
    'student_name', v_student_name,
    'school', jsonb_build_object(
      'name', v_school.name,
      'nif', v_school.nif,
      'address', v_school.address,
      'logo_url', v_school.logo_url,
      'phone', v_school.phone,
      'email', v_school.email
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_invoice(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_invoice(uuid) TO anon, authenticated;

COMMENT ON FUNCTION public.get_public_invoice(uuid) IS
  'Dados públicos mínimos de uma fatura para a página /fatura/:id aberta via QR Code.';

-- Pré-inscrição: após assinatura a candidatura fica submetida (sem passo de pagamento).

CREATE OR REPLACE FUNCTION public.sign_application_contract(
  p_token uuid,
  p_signer_name text,
  p_signature_data text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _app public.applications%ROWTYPE;
BEGIN
  SELECT * INTO _app FROM public.applications WHERE public_token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidatura não encontrada';
  END IF;
  IF p_signer_name IS NULL OR length(trim(p_signer_name)) < 2 THEN
    RAISE EXCEPTION 'Nome do signatário obrigatório';
  END IF;
  IF p_signature_data IS NULL OR length(p_signature_data) < 20 THEN
    RAISE EXCEPTION 'Assinatura inválida';
  END IF;

  UPDATE public.applications
  SET
    contract_signed_at = now(),
    contract_signer_name = trim(p_signer_name),
    contract_signature_data = p_signature_data,
    status = CASE
      WHEN status IN ('draft', 'submitted') THEN 'submitted'
      ELSE status
    END,
    updated_at = now()
  WHERE id = _app.id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sign_application_contract(uuid, text, text)
  TO anon, authenticated;

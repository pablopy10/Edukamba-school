-- Permite preencher assinatura/hash AGT em faturas que foram emitidas sem RSA
-- (ex.: validate_and_invoice_payment). Depois de assinadas, continuam imutáveis.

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
      OR COALESCE(NULLIF(btrim(OLD.document_hash), ''), '') <> '';

    -- Campos comerciais / identidade: sempre imutáveis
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

    -- Assinatura: só pode ser preenchida se ainda não existia (backfill SAF-T / AGT)
    IF v_had_signature THEN
      IF OLD.digital_signature_sha1_b64 IS DISTINCT FROM NEW.digital_signature_sha1_b64
         OR OLD.agt_signing_plaintext IS DISTINCT FROM NEW.agt_signing_plaintext
         OR OLD.document_hash IS DISTINCT FROM NEW.document_hash THEN
        RAISE EXCEPTION 'Documentos fiscais emitidos são imutáveis. Valores, numeração, dados do adquirente e assinaturas não podem ser alterados.';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$fn$;

COMMENT ON FUNCTION public.prevent_fiscal_invoice_mutation() IS
  'Imutabilidade AGT: bloqueia alterações comerciais; permite backfill de hash/assinatura quando ainda estavam vazios.';

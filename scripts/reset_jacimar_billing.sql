-- One-off: limpar cobranças e documentos fiscais de teste do Colégio Jacimar.
-- Não apaga alunos, matrículas, regras de propina nem descontos.

DO $$
DECLARE
  v_school uuid := '8e1903df-d81b-44e8-935f-fa1f01b963ed';
BEGIN
  ALTER TABLE public.invoices DISABLE TRIGGER prevent_invoice_mutation_trigger;
  ALTER TABLE public.invoices DISABLE TRIGGER trg_block_fr_open_ft;
  ALTER TABLE public.invoice_lines DISABLE TRIGGER trg_prevent_invoice_lines_mutation;
  ALTER TABLE public.fiscal_series DISABLE TRIGGER trigger_prevent_fiscal_series_tampering;

  UPDATE public.invoices
  SET referenced_invoice_id = NULL,
      original_invoice_id = NULL,
      source_document_id = NULL,
      payment_id = NULL,
      enrollment_fee_id = NULL
  WHERE school_id = v_school;

  UPDATE public.billing_items
  SET invoice_id = NULL, invoice_line_id = NULL
  WHERE school_id = v_school;

  UPDATE public.payments
  SET invoice_id = NULL,
      linked_invoice_id = NULL,
      linked_receipt_id = NULL,
      credit_note_id = NULL
  WHERE school_id = v_school;

  UPDATE public.proforma_invoices
  SET converted_invoice_id = NULL
  WHERE school_id = v_school;

  DELETE FROM public.payment_billing_items WHERE school_id = v_school;
  DELETE FROM public.payment_items WHERE school_id = v_school;
  DELETE FROM public.payment_tenders WHERE school_id = v_school;
  DELETE FROM public.payment_receipts WHERE school_id = v_school;
  DELETE FROM public.account_statements WHERE school_id = v_school;
  DELETE FROM public.debt_agreements WHERE school_id = v_school;
  DELETE FROM public.cash_sessions WHERE school_id = v_school;
  DELETE FROM public.charge_recovery_logs WHERE school_id = v_school;
  DELETE FROM public.proforma_invoices WHERE school_id = v_school;

  DELETE FROM public.invoice_lines
  WHERE invoice_id IN (SELECT id FROM public.invoices WHERE school_id = v_school);

  DELETE FROM public.invoices WHERE school_id = v_school;

  DELETE FROM public.payments WHERE school_id = v_school;
  DELETE FROM public.payments p
  WHERE p.student_fee_id IN (
    SELECT sf.id FROM public.student_fees sf
    JOIN public.students st ON st.id = sf.student_id
    WHERE st.school_id = v_school
  )
  OR p.activity_fee_id IN (
    SELECT af.id FROM public.activity_fees af
    JOIN public.students st ON st.id = af.student_id
    WHERE st.school_id = v_school
  );

  DELETE FROM public.billing_items WHERE school_id = v_school;

  DELETE FROM public.student_fees
  WHERE student_id IN (SELECT id FROM public.students WHERE school_id = v_school);

  DELETE FROM public.activity_fees
  WHERE student_id IN (SELECT id FROM public.students WHERE school_id = v_school);

  DELETE FROM public.transport_fees WHERE school_id = v_school;
  DELETE FROM public.meal_fees WHERE school_id = v_school;
  DELETE FROM public.event_fees WHERE school_id = v_school;
  DELETE FROM public.enrollment_fees WHERE school_id = v_school;

  UPDATE public.fiscal_series
  SET current_number = 0,
      documents_emitted_count = 0,
      last_hash = '',
      last_document_date = NULL
  WHERE school_id = v_school;

  UPDATE public.billing_config
  SET last_sequence = 0
  WHERE school_id = v_school;

  ALTER TABLE public.invoices ENABLE TRIGGER prevent_invoice_mutation_trigger;
  ALTER TABLE public.invoices ENABLE TRIGGER trg_block_fr_open_ft;
  ALTER TABLE public.invoice_lines ENABLE TRIGGER trg_prevent_invoice_lines_mutation;
  ALTER TABLE public.fiscal_series ENABLE TRIGGER trigger_prevent_fiscal_series_tampering;
EXCEPTION WHEN OTHERS THEN
  ALTER TABLE public.invoices ENABLE TRIGGER prevent_invoice_mutation_trigger;
  ALTER TABLE public.invoices ENABLE TRIGGER trg_block_fr_open_ft;
  ALTER TABLE public.invoice_lines ENABLE TRIGGER trg_prevent_invoice_lines_mutation;
  ALTER TABLE public.fiscal_series ENABLE TRIGGER trigger_prevent_fiscal_series_tampering;
  RAISE;
END $$;

SELECT 'student_fees' AS t, count(*)::int AS n
FROM student_fees f JOIN students st ON st.id = f.student_id
WHERE st.school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'activity_fees', count(*) FROM activity_fees f JOIN students st ON st.id = f.student_id WHERE st.school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'transport_fees', count(*) FROM transport_fees WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'meal_fees', count(*) FROM meal_fees WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'event_fees', count(*) FROM event_fees WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'enrollment_fees', count(*) FROM enrollment_fees WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'billing_items', count(*) FROM billing_items WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'payments', count(*) FROM payments WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'invoices', count(*) FROM invoices WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'debt_agreements', count(*) FROM debt_agreements WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed'
UNION ALL SELECT 'account_statements', count(*) FROM account_statements WHERE school_id = '8e1903df-d81b-44e8-935f-fa1f01b963ed';

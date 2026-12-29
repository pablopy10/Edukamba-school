-- Encarregados leem faturas e linhas dos seus educandos,
-- mesmo quando o pagamento foi registado pela escola.

CREATE OR REPLACE FUNCTION public.parent_can_read_invoice(_invoice_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.invoices i
    WHERE i.id = _invoice_id
      AND (
        i.parent_profile_id = auth.uid()
        OR i.student_id IN (
          SELECT s.id FROM public.students s WHERE s.parent_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1
          FROM public.payments py
          WHERE py.id = i.payment_id
            AND (
              py.submitted_by = auth.uid()
              OR py.payer_id = auth.uid()
              OR py.student_id IN (
                SELECT s.id FROM public.students s WHERE s.parent_id = auth.uid()
              )
              OR py.student_fee_id IN (
                SELECT sf.id
                FROM public.student_fees sf
                JOIN public.students s ON s.id = sf.student_id
                WHERE s.parent_id = auth.uid()
              )
              OR py.activity_fee_id IN (
                SELECT af.id
                FROM public.activity_fees af
                JOIN public.students s ON s.id = af.student_id
                WHERE s.parent_id = auth.uid()
              )
              OR py.transport_fee_id IN (
                SELECT tf.id
                FROM public.transport_fees tf
                JOIN public.students s ON s.id = tf.student_id
                WHERE s.parent_id = auth.uid()
              )
              OR py.meal_fee_id IN (
                SELECT mf.id
                FROM public.meal_fees mf
                JOIN public.students s ON s.id = mf.student_id
                WHERE s.parent_id = auth.uid()
              )
              OR py.event_fee_id IN (
                SELECT ef.id
                FROM public.event_fees ef
                JOIN public.students s ON s.id = ef.student_id
                WHERE s.parent_id = auth.uid()
              )
              OR py.enrollment_fee_id IN (
                SELECT enf.id
                FROM public.enrollment_fees enf
                JOIN public.students s ON s.id = enf.student_id
                WHERE s.parent_id = auth.uid()
              )
            )
        )
        OR i.enrollment_fee_id IN (
          SELECT enf.id
          FROM public.enrollment_fees enf
          JOIN public.students s ON s.id = enf.student_id
          WHERE s.parent_id = auth.uid()
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.parent_can_read_invoice(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.parent_can_read_invoice(uuid) TO authenticated;

DROP POLICY IF EXISTS "Parents read own submitted payment invoices" ON public.invoices;
CREATE POLICY "Parents read own submitted payment invoices"
ON public.invoices
FOR SELECT
TO authenticated
USING (public.parent_can_read_invoice(id));

DROP POLICY IF EXISTS "Parents read own invoice lines" ON public.invoice_lines;
CREATE POLICY "Parents read own invoice lines"
ON public.invoice_lines
FOR SELECT
TO authenticated
USING (public.parent_can_read_invoice(invoice_id));

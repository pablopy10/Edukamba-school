-- ============================================================================
-- Ledger unificado billing_items + checkout fiscal AGT
-- ============================================================================

-- ─── 1. billing_items ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.billing_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  guardian_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  source_module text NOT NULL
    CHECK (source_module IN (
      'tuition', 'transport', 'extracurricular', 'store', 'enrollment', 'fee', 'meal', 'event'
    )),
  source_reference_id uuid,
  legacy_fee_table text,
  legacy_fee_id uuid,
  description text NOT NULL,
  reference_month text,
  due_date date NOT NULL,
  base_amount numeric(14,2) NOT NULL CHECK (base_amount >= 0),
  discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  fine_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (fine_amount >= 0),
  total_amount numeric(14,2) GENERATED ALWAYS AS (base_amount - discount_amount + fine_amount) STORED,
  tax_code text NOT NULL DEFAULT 'ISE',
  tax_exemption_reason text DEFAULT 'M11',
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'INVOICED', 'PAID', 'CANCELLED')),
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE RESTRICT,
  invoice_line_id uuid,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoice_lines
  ADD COLUMN IF NOT EXISTS billing_item_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoice_lines_billing_item_id_fkey'
  ) THEN
    ALTER TABLE public.invoice_lines
      ADD CONSTRAINT invoice_lines_billing_item_id_fkey
      FOREIGN KEY (billing_item_id) REFERENCES public.billing_items(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_items_invoice_line_id_fkey'
  ) THEN
    ALTER TABLE public.billing_items
      ADD CONSTRAINT billing_items_invoice_line_id_fkey
      FOREIGN KEY (invoice_line_id) REFERENCES public.invoice_lines(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_monthly_billing_item
  ON public.billing_items (
    school_id,
    student_id,
    source_module,
    (COALESCE(source_reference_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    reference_month
  )
  WHERE reference_month IS NOT NULL AND status <> 'CANCELLED';

CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_items_legacy_fee
  ON public.billing_items (legacy_fee_table, legacy_fee_id)
  WHERE legacy_fee_id IS NOT NULL AND status <> 'CANCELLED';

CREATE INDEX IF NOT EXISTS idx_billing_items_student_status
  ON public.billing_items (school_id, student_id, status);
CREATE INDEX IF NOT EXISTS idx_billing_items_guardian
  ON public.billing_items (school_id, guardian_id, status);
CREATE INDEX IF NOT EXISTS idx_billing_items_invoice
  ON public.billing_items (invoice_id);
CREATE INDEX IF NOT EXISTS idx_billing_items_due
  ON public.billing_items (school_id, due_date)
  WHERE status = 'PENDING';

ALTER TABLE public.billing_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage billing_items" ON public.billing_items;
CREATE POLICY "School manage billing_items"
ON public.billing_items FOR ALL TO authenticated
USING (
  school_id = public.get_my_school()
  OR public.get_auth_role()::text = 'SUPER_ADMIN'
)
WITH CHECK (
  school_id = public.get_my_school()
  OR public.get_auth_role()::text = 'SUPER_ADMIN'
);

DROP POLICY IF EXISTS "Guardians read own billing_items" ON public.billing_items;
CREATE POLICY "Guardians read own billing_items"
ON public.billing_items FOR SELECT TO authenticated
USING (
  guardian_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = billing_items.student_id AND s.parent_id = auth.uid()
  )
);

-- ─── 2. payment_billing_items ───────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.payment_billing_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  billing_item_id uuid NOT NULL REFERENCES public.billing_items(id) ON DELETE RESTRICT,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, billing_item_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_billing_items_item
  ON public.payment_billing_items (billing_item_id);

ALTER TABLE public.payment_billing_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School manage payment_billing_items" ON public.payment_billing_items;
CREATE POLICY "School manage payment_billing_items"
ON public.payment_billing_items FOR ALL TO authenticated
USING (school_id = public.get_my_school() OR public.get_auth_role()::text = 'SUPER_ADMIN')
WITH CHECK (school_id = public.get_my_school() OR public.get_auth_role()::text = 'SUPER_ADMIN');

-- ─── 3. Relax payments_one_target_check (0 = ledger-only; 1 = legacy) ───────

ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_one_target_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_one_target_check CHECK (
  num_nonnulls(
    student_fee_id, activity_fee_id, transport_fee_id, enrollment_fee_id, meal_fee_id, event_fee_id
  ) <= 1
);

DROP POLICY IF EXISTS "Staff can register payments" ON public.payments;
CREATE POLICY "Staff can register payments"
ON public.payments FOR INSERT TO authenticated
WITH CHECK (
  (school_id = public.get_my_school() OR public.get_auth_role()::text = 'SUPER_ADMIN')
  AND (submitted_by = auth.uid() OR submitted_by IS NULL)
  AND (public.auth_can_manage_school_payments() OR public.get_auth_role()::text = 'SUPER_ADMIN')
  AND num_nonnulls(
    student_fee_id, activity_fee_id, transport_fee_id, enrollment_fee_id, meal_fee_id, event_fee_id
  ) <= 1
);

-- ─── 4. Backfill from legacy fee tables ─────────────────────────────────────

INSERT INTO public.billing_items (
  school_id, student_id, guardian_id, source_module, source_reference_id,
  legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
  base_amount, discount_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
)
SELECT
  st.school_id,
  sf.student_id,
  st.parent_id,
  'tuition',
  sf.academic_year_id,
  'student_fees',
  sf.id,
  COALESCE(
    'Propina ' || CASE sf.month_index
      WHEN 1 THEN 'Janeiro' WHEN 2 THEN 'Fevereiro' WHEN 3 THEN 'Março' WHEN 4 THEN 'Abril'
      WHEN 5 THEN 'Maio' WHEN 6 THEN 'Junho' WHEN 7 THEN 'Julho' WHEN 8 THEN 'Agosto'
      WHEN 9 THEN 'Setembro' WHEN 10 THEN 'Outubro' WHEN 11 THEN 'Novembro' WHEN 12 THEN 'Dezembro'
      ELSE COALESCE(sf.month_index::text, '')
    END,
    'Propina'
  ),
  to_char(sf.due_date, 'YYYY-MM'),
  sf.due_date,
  GREATEST(0, COALESCE(sf.amount_due, 0)),
  0,
  GREATEST(0, COALESCE(sf.late_fee_amount, 0)),
  'ISE',
  'M11',
  CASE WHEN COALESCE(sf.is_paid, false) THEN 'PAID' ELSE 'PENDING' END,
  CASE WHEN COALESCE(sf.is_paid, false) THEN now() ELSE NULL END
FROM public.student_fees sf
JOIN public.students st ON st.id = sf.student_id
WHERE st.school_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.billing_items b
    WHERE b.legacy_fee_table = 'student_fees' AND b.legacy_fee_id = sf.id
  );

INSERT INTO public.billing_items (
  school_id, student_id, guardian_id, source_module, source_reference_id,
  legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
  base_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
)
SELECT
  tf.school_id, tf.student_id, st.parent_id, 'transport', tf.route_id,
  'transport_fees', tf.id, 'Transporte', to_char(tf.due_date, 'YYYY-MM'), tf.due_date,
  GREATEST(0, COALESCE(tf.amount_due, 0)), 0, 'ISE', 'M04',
  CASE WHEN COALESCE(tf.is_paid, false) THEN 'PAID' ELSE 'PENDING' END,
  CASE WHEN COALESCE(tf.is_paid, false) THEN now() ELSE NULL END
FROM public.transport_fees tf
JOIN public.students st ON st.id = tf.student_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.billing_items b
  WHERE b.legacy_fee_table = 'transport_fees' AND b.legacy_fee_id = tf.id
);

INSERT INTO public.billing_items (
  school_id, student_id, guardian_id, source_module, source_reference_id,
  legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
  base_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
)
SELECT
  af.school_id, af.student_id, st.parent_id, 'extracurricular', af.activity_id,
  'activity_fees', af.id, 'Extracurricular', to_char(af.due_date, 'YYYY-MM'), af.due_date,
  GREATEST(0, COALESCE(af.amount_due, 0)), 0, 'ISE', 'M11',
  CASE WHEN COALESCE(af.is_paid, false) THEN 'PAID' ELSE 'PENDING' END,
  CASE WHEN COALESCE(af.is_paid, false) THEN now() ELSE NULL END
FROM public.activity_fees af
JOIN public.students st ON st.id = af.student_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.billing_items b
  WHERE b.legacy_fee_table = 'activity_fees' AND b.legacy_fee_id = af.id
);

INSERT INTO public.billing_items (
  school_id, student_id, guardian_id, source_module, source_reference_id,
  legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
  base_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
)
SELECT
  mf.school_id, mf.student_id, st.parent_id, 'meal', mf.meal_program_id,
  'meal_fees', mf.id, 'Refeição', to_char(mf.due_date, 'YYYY-MM'), mf.due_date,
  GREATEST(0, COALESCE(mf.amount_due, 0)), 0, 'ISE', 'M11',
  CASE WHEN COALESCE(mf.is_paid, false) THEN 'PAID' ELSE 'PENDING' END,
  CASE WHEN COALESCE(mf.is_paid, false) THEN now() ELSE NULL END
FROM public.meal_fees mf
JOIN public.students st ON st.id = mf.student_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.billing_items b
  WHERE b.legacy_fee_table = 'meal_fees' AND b.legacy_fee_id = mf.id
);

INSERT INTO public.billing_items (
  school_id, student_id, guardian_id, source_module, source_reference_id,
  legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
  base_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
)
SELECT
  ef.school_id, ef.student_id, st.parent_id, 'enrollment', ef.enrollment_id,
  'enrollment_fees', ef.id,
  COALESCE('Matrícula - ' || ef.fee_type, 'Matrícula'),
  NULL, ef.due_date,
  GREATEST(0, COALESCE(ef.amount_due, 0)), 0, 'ISE', 'M11',
  CASE WHEN COALESCE(ef.is_paid, false) THEN 'PAID' ELSE 'PENDING' END,
  CASE WHEN COALESCE(ef.is_paid, false) THEN now() ELSE NULL END
FROM public.enrollment_fees ef
JOIN public.students st ON st.id = ef.student_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.billing_items b
  WHERE b.legacy_fee_table = 'enrollment_fees' AND b.legacy_fee_id = ef.id
);

INSERT INTO public.billing_items (
  school_id, student_id, guardian_id, source_module, source_reference_id,
  legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
  base_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
)
SELECT
  ev.school_id, ev.student_id, st.parent_id, 'event', ev.event_id,
  'event_fees', ev.id, 'Evento', to_char(ev.due_date, 'YYYY-MM'), ev.due_date,
  GREATEST(0, COALESCE(ev.amount_due, 0)), 0, 'ISE', 'M11',
  CASE WHEN COALESCE(ev.is_paid, false) THEN 'PAID' ELSE 'PENDING' END,
  CASE WHEN COALESCE(ev.is_paid, false) THEN now() ELSE NULL END
FROM public.event_fees ev
JOIN public.students st ON st.id = ev.student_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.billing_items b
  WHERE b.legacy_fee_table = 'event_fees' AND b.legacy_fee_id = ev.id
);

-- ─── 5. Sync triggers: legacy fee INSERT/UPDATE → billing_items ────────────

CREATE OR REPLACE FUNCTION public.upsert_billing_item_from_legacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_module text;
  v_table text := TG_TABLE_NAME;
  v_school uuid;
  v_guardian uuid;
  v_desc text;
  v_ref_month text;
  v_source_ref uuid;
  v_base numeric;
  v_fine numeric := 0;
  v_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.billing_items
    SET status = 'CANCELLED', updated_at = now()
    WHERE legacy_fee_table = v_table AND legacy_fee_id = OLD.id AND status = 'PENDING';
    RETURN OLD;
  END IF;

  SELECT s.school_id, s.parent_id INTO v_school, v_guardian
  FROM public.students s WHERE s.id = NEW.student_id;

  IF v_school IS NULL AND TG_TABLE_NAME <> 'student_fees' THEN
    v_school := NEW.school_id;
  END IF;

  v_base := GREATEST(0, COALESCE(NEW.amount_due, 0));
  v_status := CASE WHEN COALESCE(NEW.is_paid, false) THEN 'PAID' ELSE 'PENDING' END;
  v_ref_month := to_char(NEW.due_date, 'YYYY-MM');

  IF v_table = 'student_fees' THEN
    v_module := 'tuition';
    v_source_ref := NEW.academic_year_id;
    v_fine := GREATEST(0, COALESCE(NEW.late_fee_amount, 0) + COALESCE(NEW.interest_amount, 0));
    v_desc := 'Propina ' || COALESCE((ARRAY[
      'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
      'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'
    ])[NEW.month_index], '');
  ELSIF v_table = 'transport_fees' THEN
    v_module := 'transport'; v_source_ref := NEW.route_id; v_desc := 'Transporte';
  ELSIF v_table = 'activity_fees' THEN
    v_module := 'extracurricular'; v_source_ref := NEW.activity_id; v_desc := 'Extracurricular';
  ELSIF v_table = 'meal_fees' THEN
    v_module := 'meal'; v_source_ref := NEW.meal_program_id; v_desc := 'Refeição';
  ELSIF v_table = 'enrollment_fees' THEN
    v_module := 'enrollment'; v_source_ref := NEW.enrollment_id;
    v_desc := COALESCE('Matrícula - ' || NEW.fee_type, 'Matrícula');
    v_ref_month := NULL;
  ELSIF v_table = 'event_fees' THEN
    v_module := 'event'; v_source_ref := NEW.event_id; v_desc := 'Evento';
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.billing_items (
    school_id, student_id, guardian_id, source_module, source_reference_id,
    legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
    base_amount, discount_amount, fine_amount, tax_code, tax_exemption_reason, status,
    paid_at, updated_at
  ) VALUES (
    COALESCE(v_school, NEW.school_id),
    NEW.student_id,
    v_guardian,
    v_module,
    v_source_ref,
    v_table,
    NEW.id,
    trim(v_desc),
    v_ref_month,
    NEW.due_date,
    v_base,
    0,
    v_fine,
    'ISE',
    CASE WHEN v_module = 'transport' THEN 'M04' ELSE 'M11' END,
    v_status,
    CASE WHEN v_status = 'PAID' THEN now() ELSE NULL END,
    now()
  )
  ON CONFLICT (legacy_fee_table, legacy_fee_id) WHERE legacy_fee_id IS NOT NULL AND status <> 'CANCELLED'
  DO UPDATE SET
    base_amount = EXCLUDED.base_amount,
    fine_amount = EXCLUDED.fine_amount,
    due_date = EXCLUDED.due_date,
    description = EXCLUDED.description,
    reference_month = EXCLUDED.reference_month,
    status = CASE
      WHEN public.billing_items.status IN ('INVOICED', 'PAID') THEN public.billing_items.status
      ELSE EXCLUDED.status
    END,
    paid_at = CASE
      WHEN EXCLUDED.status = 'PAID' THEN COALESCE(public.billing_items.paid_at, now())
      ELSE public.billing_items.paid_at
    END,
    updated_at = now();

  RETURN NEW;
EXCEPTION WHEN unique_violation THEN
  -- monthly unique may collide; ignore if already present
  RETURN NEW;
END;
$$;

-- Partial unique for ON CONFLICT (legacy) — PostgreSQL needs constraint name for ON CONFLICT
-- Recreate as named unique constraint via unique index already exists; use alternative upsert:

CREATE OR REPLACE FUNCTION public.upsert_billing_item_from_legacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_module text;
  v_table text := TG_TABLE_NAME;
  v_school uuid;
  v_guardian uuid;
  v_desc text;
  v_ref_month text;
  v_source_ref uuid;
  v_base numeric;
  v_fine numeric := 0;
  v_status text;
  v_existing uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.billing_items
    SET status = 'CANCELLED', updated_at = now()
    WHERE legacy_fee_table = v_table AND legacy_fee_id = OLD.id AND status = 'PENDING';
    RETURN OLD;
  END IF;

  SELECT s.school_id, s.parent_id INTO v_school, v_guardian
  FROM public.students s WHERE s.id = NEW.student_id;

  v_base := GREATEST(0, COALESCE(NEW.amount_due, 0));
  v_status := CASE WHEN COALESCE(NEW.is_paid, false) THEN 'PAID' ELSE 'PENDING' END;
  v_ref_month := to_char(NEW.due_date, 'YYYY-MM');

  IF v_table = 'student_fees' THEN
    v_module := 'tuition';
    v_source_ref := NEW.academic_year_id;
    v_school := COALESCE(v_school, (SELECT school_id FROM public.students WHERE id = NEW.student_id));
    v_fine := GREATEST(
      0,
      COALESCE(NEW.late_fee_amount, 0)
        + COALESCE(NULLIF(to_jsonb(NEW)->>'interest_amount', '')::numeric, 0)
    );
    v_desc := 'Propina ' || COALESCE((ARRAY[
      'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
      'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'
    ])[NEW.month_index], '');
  ELSIF v_table = 'transport_fees' THEN
    v_module := 'transport'; v_school := NEW.school_id; v_source_ref := NEW.route_id; v_desc := 'Transporte';
  ELSIF v_table = 'activity_fees' THEN
    v_module := 'extracurricular'; v_school := NEW.school_id; v_source_ref := NEW.activity_id; v_desc := 'Extracurricular';
  ELSIF v_table = 'meal_fees' THEN
    v_module := 'meal'; v_school := NEW.school_id; v_source_ref := NEW.meal_program_id; v_desc := 'Refeição';
  ELSIF v_table = 'enrollment_fees' THEN
    v_module := 'enrollment'; v_school := NEW.school_id; v_source_ref := NEW.enrollment_id;
    v_desc := COALESCE('Matrícula - ' || NEW.fee_type, 'Matrícula');
    v_ref_month := NULL;
  ELSIF v_table = 'event_fees' THEN
    v_module := 'event'; v_school := NEW.school_id; v_source_ref := NEW.event_id; v_desc := 'Evento';
  ELSE
    RETURN NEW;
  END IF;

  IF v_school IS NULL THEN RETURN NEW; END IF;

  SELECT id INTO v_existing
  FROM public.billing_items
  WHERE legacy_fee_table = v_table AND legacy_fee_id = NEW.id
  LIMIT 1;

  IF v_existing IS NOT NULL THEN
    UPDATE public.billing_items SET
      base_amount = v_base,
      fine_amount = v_fine,
      due_date = NEW.due_date,
      description = trim(v_desc),
      reference_month = v_ref_month,
      guardian_id = COALESCE(v_guardian, guardian_id),
      status = CASE WHEN status IN ('INVOICED', 'PAID') THEN status ELSE v_status END,
      paid_at = CASE WHEN v_status = 'PAID' THEN COALESCE(paid_at, now()) ELSE paid_at END,
      updated_at = now()
    WHERE id = v_existing;
  ELSE
    INSERT INTO public.billing_items (
      school_id, student_id, guardian_id, source_module, source_reference_id,
      legacy_fee_table, legacy_fee_id, description, reference_month, due_date,
      base_amount, discount_amount, fine_amount, tax_code, tax_exemption_reason, status, paid_at
    ) VALUES (
      v_school, NEW.student_id, v_guardian, v_module, v_source_ref,
      v_table, NEW.id, trim(v_desc), v_ref_month, NEW.due_date,
      v_base, 0, v_fine, 'ISE',
      CASE WHEN v_module = 'transport' THEN 'M04' ELSE 'M11' END,
      v_status,
      CASE WHEN v_status = 'PAID' THEN now() ELSE NULL END
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_sync_student_fees ON public.student_fees;
CREATE TRIGGER trg_billing_sync_student_fees
AFTER INSERT OR UPDATE OR DELETE ON public.student_fees
FOR EACH ROW EXECUTE FUNCTION public.upsert_billing_item_from_legacy();

DROP TRIGGER IF EXISTS trg_billing_sync_transport_fees ON public.transport_fees;
CREATE TRIGGER trg_billing_sync_transport_fees
AFTER INSERT OR UPDATE OR DELETE ON public.transport_fees
FOR EACH ROW EXECUTE FUNCTION public.upsert_billing_item_from_legacy();

DROP TRIGGER IF EXISTS trg_billing_sync_activity_fees ON public.activity_fees;
CREATE TRIGGER trg_billing_sync_activity_fees
AFTER INSERT OR UPDATE OR DELETE ON public.activity_fees
FOR EACH ROW EXECUTE FUNCTION public.upsert_billing_item_from_legacy();

DROP TRIGGER IF EXISTS trg_billing_sync_meal_fees ON public.meal_fees;
CREATE TRIGGER trg_billing_sync_meal_fees
AFTER INSERT OR UPDATE OR DELETE ON public.meal_fees
FOR EACH ROW EXECUTE FUNCTION public.upsert_billing_item_from_legacy();

DROP TRIGGER IF EXISTS trg_billing_sync_enrollment_fees ON public.enrollment_fees;
CREATE TRIGGER trg_billing_sync_enrollment_fees
AFTER INSERT OR UPDATE OR DELETE ON public.enrollment_fees
FOR EACH ROW EXECUTE FUNCTION public.upsert_billing_item_from_legacy();

DROP TRIGGER IF EXISTS trg_billing_sync_event_fees ON public.event_fees;
CREATE TRIGGER trg_billing_sync_event_fees
AFTER INSERT OR UPDATE OR DELETE ON public.event_fees
FOR EACH ROW EXECUTE FUNCTION public.upsert_billing_item_from_legacy();

-- Sync paid flag back to legacy when billing_item paid
CREATE OR REPLACE FUNCTION public.sync_legacy_fee_paid_from_billing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'PAID' AND (OLD.status IS DISTINCT FROM 'PAID') AND NEW.legacy_fee_id IS NOT NULL THEN
    IF NEW.legacy_fee_table = 'student_fees' THEN
      UPDATE public.student_fees SET is_paid = true WHERE id = NEW.legacy_fee_id;
    ELSIF NEW.legacy_fee_table = 'transport_fees' THEN
      UPDATE public.transport_fees SET is_paid = true WHERE id = NEW.legacy_fee_id;
    ELSIF NEW.legacy_fee_table = 'activity_fees' THEN
      UPDATE public.activity_fees SET is_paid = true WHERE id = NEW.legacy_fee_id;
    ELSIF NEW.legacy_fee_table = 'meal_fees' THEN
      UPDATE public.meal_fees SET is_paid = true WHERE id = NEW.legacy_fee_id;
    ELSIF NEW.legacy_fee_table = 'enrollment_fees' THEN
      UPDATE public.enrollment_fees SET is_paid = true WHERE id = NEW.legacy_fee_id;
    ELSIF NEW.legacy_fee_table = 'event_fees' THEN
      UPDATE public.event_fees SET is_paid = true WHERE id = NEW.legacy_fee_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_sync_legacy_paid ON public.billing_items;
CREATE TRIGGER trg_billing_sync_legacy_paid
AFTER UPDATE OF status ON public.billing_items
FOR EACH ROW EXECUTE FUNCTION public.sync_legacy_fee_paid_from_billing();

-- ─── 6. checkout_billing_items (prepara payment; emissão assinada no Edge/cliente) ─

CREATE OR REPLACE FUNCTION public.checkout_billing_items(
  p_item_ids uuid[],
  p_mode text DEFAULT 'FR',
  p_tenders jsonb DEFAULT '[]'::jsonb,
  p_pos_terminal_id uuid DEFAULT NULL,
  p_cash_session_id uuid DEFAULT NULL,
  p_payment_method text DEFAULT 'Numerário'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode text := upper(trim(COALESCE(p_mode, 'FR')));
  v_school uuid;
  v_guardian uuid;
  v_student uuid;
  v_total numeric := 0;
  v_payment_id uuid;
  v_count int;
  r record;
  t jsonb;
  v_tender_sum numeric := 0;
BEGIN
  IF v_mode NOT IN ('FR', 'FT') THEN
    RAISE EXCEPTION 'mode inválido: use FR ou FT';
  END IF;
  IF p_item_ids IS NULL OR array_length(p_item_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Nenhum billing_item seleccionado';
  END IF;

  SELECT COUNT(*), MIN(school_id), MIN(guardian_id), MIN(student_id)
  INTO v_count, v_school, v_guardian, v_student
  FROM public.billing_items
  WHERE id = ANY(p_item_ids)
    AND status = 'PENDING';

  IF v_count IS DISTINCT FROM array_length(p_item_ids, 1) THEN
    RAISE EXCEPTION 'Um ou mais itens não estão PENDING ou não existem';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.billing_items
    WHERE id = ANY(p_item_ids)
    GROUP BY school_id
    HAVING COUNT(DISTINCT school_id) > 0 AND MIN(school_id) IS DISTINCT FROM MAX(school_id)
  ) THEN
    RAISE EXCEPTION 'Itens de escolas diferentes';
  END IF;

  IF public.get_my_school() IS DISTINCT FROM v_school
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;

  SELECT COALESCE(SUM(total_amount), 0) INTO v_total
  FROM public.billing_items WHERE id = ANY(p_item_ids);

  IF v_mode = 'FR' THEN
    IF p_tenders IS NULL OR jsonb_typeof(p_tenders) <> 'array' OR jsonb_array_length(p_tenders) = 0 THEN
      p_tenders := jsonb_build_array(jsonb_build_object('method', 'numerario', 'amount', v_total));
    END IF;
    SELECT COALESCE(SUM((x->>'amount')::numeric), 0) INTO v_tender_sum
    FROM jsonb_array_elements(p_tenders) x;
    IF abs(v_tender_sum - v_total) > 0.05 THEN
      RAISE EXCEPTION 'Totais não batem: itens % vs tenders %', v_total, v_tender_sum;
    END IF;
  END IF;

  INSERT INTO public.payments (
    school_id, amount_paid, method, payment_date, status,
    submitted_by, student_id, is_pos_checkout, pos_terminal_id, cash_session_id
  ) VALUES (
    v_school,
    v_total,
    COALESCE(NULLIF(trim(p_payment_method), ''), 'Numerário'),
    CURRENT_DATE,
    CASE WHEN v_mode = 'FR' THEN 'validado' ELSE 'pendente' END,
    auth.uid(),
    v_student,
    true,
    p_pos_terminal_id,
    p_cash_session_id
  )
  RETURNING id INTO v_payment_id;

  FOR r IN SELECT id, total_amount FROM public.billing_items WHERE id = ANY(p_item_ids)
  LOOP
    INSERT INTO public.payment_billing_items (payment_id, billing_item_id, school_id, amount)
    VALUES (v_payment_id, r.id, v_school, r.total_amount);
  END LOOP;

  IF v_mode = 'FR' THEN
    FOR t IN SELECT * FROM jsonb_array_elements(p_tenders)
    LOOP
      INSERT INTO public.payment_tenders (payment_id, school_id, method, amount)
      VALUES (
        v_payment_id,
        v_school,
        COALESCE(NULLIF(trim(t->>'method'), ''), 'numerario'),
        (t->>'amount')::numeric
      );
    END LOOP;
  END IF;

  -- Lock items as INVOICED until client attaches signed invoice; FR will move to PAID after emit
  UPDATE public.billing_items
  SET status = 'INVOICED', updated_at = now()
  WHERE id = ANY(p_item_ids);

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment_id,
    'school_id', v_school,
    'guardian_id', v_guardian,
    'student_id', v_student,
    'gross_total', v_total,
    'mode', v_mode,
    'item_ids', to_jsonb(p_item_ids),
    'lines', (
      SELECT jsonb_agg(jsonb_build_object(
        'billing_item_id', bi.id,
        'description', bi.description,
        'amount', bi.total_amount,
        'tax_code', bi.tax_code,
        'tax_exemption_reason', bi.tax_exemption_reason,
        'student_id', bi.student_id,
        'source_module', bi.source_module
      ) ORDER BY bi.due_date, bi.description)
      FROM public.billing_items bi WHERE bi.id = ANY(p_item_ids)
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.checkout_billing_items(uuid[], text, jsonb, uuid, uuid, text)
  TO authenticated;

-- Finalize after fiscal emit: attach invoice + lines, mark PAID for FR
CREATE OR REPLACE FUNCTION public.finalize_billing_checkout(
  p_payment_id uuid,
  p_invoice_id uuid,
  p_mode text DEFAULT 'FR'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode text := upper(trim(COALESCE(p_mode, 'FR')));
  v_school uuid;
  r record;
  v_line_id uuid;
  v_n int := 0;
BEGIN
  SELECT school_id INTO v_school FROM public.payments WHERE id = p_payment_id;
  IF v_school IS NULL THEN RAISE EXCEPTION 'Pagamento não encontrado'; END IF;
  IF public.get_my_school() IS DISTINCT FROM v_school
     AND public.get_auth_role()::text IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;

  UPDATE public.payments SET invoice_id = p_invoice_id WHERE id = p_payment_id;

  FOR r IN
    SELECT bi.*
    FROM public.payment_billing_items pbi
    JOIN public.billing_items bi ON bi.id = pbi.billing_item_id
    WHERE pbi.payment_id = p_payment_id
    ORDER BY bi.due_date, bi.description
  LOOP
    v_n := v_n + 1;
    INSERT INTO public.invoice_lines (
      invoice_id, line_number, product_code, product_description,
      quantity, unit_of_measure, unit_price, credit_amount, debit_amount,
      tax_type, tax_country_region, tax_code, tax_percentage,
      tax_exemption_code, tax_exemption_reason, billing_item_id
    ) VALUES (
      p_invoice_id, v_n, 'SERV-' || upper(r.source_module), r.description,
      1, 'UN', r.total_amount, r.total_amount, 0,
      'IVA', 'AO', COALESCE(r.tax_code, 'ISE'), 0,
      COALESCE(r.tax_exemption_reason, 'M11'),
      CASE WHEN COALESCE(r.tax_exemption_reason, 'M11') = 'M04'
        THEN 'Não sujeito - transporte escolar'
        ELSE 'Isenção no domínio da educação'
      END,
      r.id
    )
    RETURNING id INTO v_line_id;

    UPDATE public.billing_items SET
      invoice_id = p_invoice_id,
      invoice_line_id = v_line_id,
      status = CASE WHEN v_mode = 'FR' THEN 'PAID' ELSE 'INVOICED' END,
      paid_at = CASE WHEN v_mode = 'FR' THEN now() ELSE paid_at END,
      updated_at = now()
    WHERE id = r.id;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'lines', v_n, 'invoice_id', p_invoice_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.finalize_billing_checkout(uuid, uuid, text) TO authenticated;

-- Settle FT with RC: mark linked billing_items PAID
CREATE OR REPLACE FUNCTION public.settle_billing_items_with_rc(
  p_ft_invoice_id uuid,
  p_rc_invoice_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n int;
BEGIN
  UPDATE public.billing_items
  SET status = 'PAID',
      paid_at = now(),
      updated_at = now()
  WHERE invoice_id = p_ft_invoice_id
    AND status = 'INVOICED';
  GET DIAGNOSTICS v_n = ROW_COUNT;

  RETURN jsonb_build_object('ok', true, 'settled', v_n, 'ft_invoice_id', p_ft_invoice_id, 'rc_invoice_id', p_rc_invoice_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.settle_billing_items_with_rc(uuid, uuid) TO authenticated;

-- Reopen items after NC/RE (partial: by amount match full reopen for now)
CREATE OR REPLACE FUNCTION public.reopen_billing_items_after_credit(
  p_original_invoice_id uuid,
  p_full boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n int;
BEGIN
  IF p_full THEN
    UPDATE public.billing_items
    SET status = 'PENDING',
        invoice_id = NULL,
        invoice_line_id = NULL,
        paid_at = NULL,
        updated_at = now()
    WHERE invoice_id = p_original_invoice_id
      AND status IN ('INVOICED', 'PAID');
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'reopened', v_n);
END;
$$;

GRANT EXECUTE ON FUNCTION public.reopen_billing_items_after_credit(uuid, boolean) TO authenticated;

-- Compat view for pending charges
CREATE OR REPLACE VIEW public.v_billing_items_pending AS
SELECT *
FROM public.billing_items
WHERE status = 'PENDING';

COMMENT ON TABLE public.billing_items IS
  'Ledger unificado de cobranças internas; documentos fiscais ficam em invoices/invoice_lines.';

COMMENT ON VIEW public.v_billing_items_pending IS
  'Compat: leitura de cobranças em aberto. Módulos devem liquidar via checkout_billing_items / billingLedgerService, não emitir fatura ad-hoc.';

-- Compat aliases (read-only hints for gradual UI migration)
CREATE OR REPLACE VIEW public.v_legacy_student_fees_as_billing AS
SELECT b.*
FROM public.billing_items b
WHERE b.source_module = 'tuition' AND b.status <> 'CANCELLED';

CREATE OR REPLACE VIEW public.v_legacy_transport_fees_as_billing AS
SELECT b.*
FROM public.billing_items b
WHERE b.source_module = 'transport' AND b.status <> 'CANCELLED';

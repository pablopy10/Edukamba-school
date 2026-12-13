-- Secretaria Digital: pré-inscrição, ficha 360º, documentos académicos com QR.

-- ─── 1. Pré-inscrição (applications) ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.school_leads(id) ON DELETE SET NULL,
  student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE SET NULL,
  desired_classroom_id uuid REFERENCES public.classrooms(id) ON DELETE SET NULL,
  desired_grade text,
  desired_shift text
    CHECK (desired_shift IS NULL OR desired_shift IN ('Manhã', 'Tarde', 'Integral')),
  parent_name text NOT NULL,
  parent_phone text NOT NULL,
  parent_email text,
  parent_tax_id text,
  student_name text NOT NULL,
  student_birth_date date,
  student_gender text,
  notes text,
  contract_signed_at timestamptz,
  contract_signer_name text,
  contract_signature_data text,
  fee_amount numeric(14,2),
  fee_proof_url text,
  fee_paid_at timestamptz,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN (
      'draft', 'submitted', 'under_review', 'accepted', 'rejected', 'converted', 'cancelled'
    )),
  source text NOT NULL DEFAULT 'website_pre_enrollment',
  public_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS applications_school_status_idx
  ON public.applications (school_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.application_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  doc_type text NOT NULL
    CHECK (doc_type IN ('bi', 'cedula', 'vaccine', 'certificate', 'contract', 'fee_proof', 'other')),
  file_url text NOT NULL,
  file_name text,
  mime_type text,
  validation_status text NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending', 'approved', 'rejected')),
  validation_notes text,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS application_documents_app_idx
  ON public.application_documents (application_id);

ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School staff manage applications" ON public.applications;
CREATE POLICY "School staff manage applications"
ON public.applications FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_admin())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_admin());

DROP POLICY IF EXISTS "School staff manage application documents" ON public.application_documents;
CREATE POLICY "School staff manage application documents"
ON public.application_documents FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_admin())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_admin());

-- Public: submit application by website slug
CREATE OR REPLACE FUNCTION public.submit_school_application(
  p_slug text,
  p_parent_name text,
  p_parent_phone text,
  p_student_name text,
  p_parent_email text DEFAULT NULL,
  p_parent_tax_id text DEFAULT NULL,
  p_student_birth_date date DEFAULT NULL,
  p_student_gender text DEFAULT NULL,
  p_desired_grade text DEFAULT NULL,
  p_desired_shift text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_academic_year_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _fee numeric(14,2);
  _app public.applications%ROWTYPE;
  _lead_id uuid;
BEGIN
  IF p_slug IS NULL OR length(trim(p_slug)) < 2 THEN
    RAISE EXCEPTION 'slug inválido';
  END IF;
  IF p_parent_name IS NULL OR length(trim(p_parent_name)) < 2 THEN
    RAISE EXCEPTION 'Nome do encarregado obrigatório';
  END IF;
  IF p_parent_phone IS NULL OR length(trim(p_parent_phone)) < 6 THEN
    RAISE EXCEPTION 'Telefone do encarregado obrigatório';
  END IF;
  IF p_student_name IS NULL OR length(trim(p_student_name)) < 2 THEN
    RAISE EXCEPTION 'Nome do aluno obrigatório';
  END IF;

  SELECT w.school_id INTO _school_id
  FROM public.school_websites w
  WHERE w.slug = lower(trim(p_slug)) AND w.is_published = true
  LIMIT 1;

  IF _school_id IS NULL THEN
    RAISE EXCEPTION 'Escola não encontrada ou site não publicado';
  END IF;

  SELECT COALESCE(
    NULLIF((s.settings->>'enrollment_fee_new')::numeric, 0),
    0
  )
  INTO _fee
  FROM public.schools s
  WHERE s.id = _school_id;

  INSERT INTO public.school_leads (
    school_id, source, parent_name, parent_phone, parent_email,
    student_name, desired_grade, desired_shift, notes, status
  ) VALUES (
    _school_id, 'website_form', trim(p_parent_name), trim(p_parent_phone),
    NULLIF(trim(COALESCE(p_parent_email, '')), ''),
    trim(p_student_name), NULLIF(trim(COALESCE(p_desired_grade, '')), ''),
    NULLIF(trim(COALESCE(p_desired_shift, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    'pre_matricula'
  )
  RETURNING id INTO _lead_id;

  INSERT INTO public.applications (
    school_id, lead_id, academic_year_id,
    parent_name, parent_phone, parent_email, parent_tax_id,
    student_name, student_birth_date, student_gender,
    desired_grade, desired_shift, notes, fee_amount, status
  ) VALUES (
    _school_id, _lead_id, p_academic_year_id,
    trim(p_parent_name), trim(p_parent_phone),
    NULLIF(trim(COALESCE(p_parent_email, '')), ''),
    NULLIF(trim(COALESCE(p_parent_tax_id, '')), ''),
    trim(p_student_name), p_student_birth_date,
    NULLIF(trim(COALESCE(p_student_gender, '')), ''),
    NULLIF(trim(COALESCE(p_desired_grade, '')), ''),
    NULLIF(trim(COALESCE(p_desired_shift, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    _fee, 'submitted'
  )
  RETURNING * INTO _app;

  RETURN jsonb_build_object(
    'id', _app.id,
    'public_token', _app.public_token,
    'fee_amount', _app.fee_amount,
    'status', _app.status,
    'school_id', _app.school_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_school_application(
  text, text, text, text, text, text, date, text, text, text, text, uuid
) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_application_by_token(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _app public.applications%ROWTYPE;
  _docs jsonb;
  _school_name text;
BEGIN
  SELECT * INTO _app FROM public.applications WHERE public_token = p_token;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'doc_type', d.doc_type,
    'file_url', d.file_url,
    'file_name', d.file_name,
    'validation_status', d.validation_status,
    'uploaded_at', d.uploaded_at
  ) ORDER BY d.uploaded_at), '[]'::jsonb)
  INTO _docs
  FROM public.application_documents d
  WHERE d.application_id = _app.id;

  SELECT name INTO _school_name FROM public.schools WHERE id = _app.school_id;

  RETURN jsonb_build_object(
    'id', _app.id,
    'public_token', _app.public_token,
    'school_id', _app.school_id,
    'school_name', _school_name,
    'parent_name', _app.parent_name,
    'parent_phone', _app.parent_phone,
    'parent_email', _app.parent_email,
    'student_name', _app.student_name,
    'student_birth_date', _app.student_birth_date,
    'desired_grade', _app.desired_grade,
    'desired_shift', _app.desired_shift,
    'status', _app.status,
    'fee_amount', _app.fee_amount,
    'fee_proof_url', _app.fee_proof_url,
    'fee_paid_at', _app.fee_paid_at,
    'contract_signed_at', _app.contract_signed_at,
    'contract_signer_name', _app.contract_signer_name,
    'documents', _docs
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_application_by_token(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.attach_application_document(
  p_token uuid,
  p_doc_type text,
  p_file_url text,
  p_file_name text DEFAULT NULL,
  p_mime_type text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _app public.applications%ROWTYPE;
  _id uuid;
BEGIN
  SELECT * INTO _app FROM public.applications WHERE public_token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidatura não encontrada';
  END IF;
  IF _app.status IN ('converted', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Candidatura já encerrada';
  END IF;
  IF p_doc_type IS NULL OR p_doc_type NOT IN ('bi','cedula','vaccine','certificate','contract','fee_proof','other') THEN
    RAISE EXCEPTION 'Tipo de documento inválido';
  END IF;
  IF p_file_url IS NULL OR length(trim(p_file_url)) < 8 THEN
    RAISE EXCEPTION 'URL do ficheiro inválida';
  END IF;

  INSERT INTO public.application_documents (
    application_id, school_id, doc_type, file_url, file_name, mime_type
  ) VALUES (
    _app.id, _app.school_id, p_doc_type, trim(p_file_url),
    NULLIF(trim(COALESCE(p_file_name, '')), ''),
    NULLIF(trim(COALESCE(p_mime_type, '')), '')
  )
  RETURNING id INTO _id;

  IF p_doc_type = 'fee_proof' THEN
    UPDATE public.applications
    SET fee_proof_url = trim(p_file_url), updated_at = now()
    WHERE id = _app.id;
  END IF;

  RETURN _id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.attach_application_document(uuid, text, text, text, text)
  TO anon, authenticated;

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
    updated_at = now()
  WHERE id = _app.id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sign_application_contract(uuid, text, text)
  TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.resolve_application_upload_token(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _app public.applications%ROWTYPE;
BEGIN
  SELECT * INTO _app FROM public.applications WHERE public_token = p_token;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF _app.status IN ('converted', 'rejected', 'cancelled') THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('school_id', _app.school_id, 'application_id', _app.id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_application_upload_token(uuid) TO anon, authenticated;

-- ─── 2. Ficha 360º (students + authorized pickups) ─────────────────────────

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS blood_type text,
  ADD COLUMN IF NOT EXISTS allergies text,
  ADD COLUMN IF NOT EXISTS dietary_restrictions text,
  ADD COLUMN IF NOT EXISTS emergency_contact_name text,
  ADD COLUMN IF NOT EXISTS emergency_contact_phone text,
  ADD COLUMN IF NOT EXISTS residence_address text,
  ADD COLUMN IF NOT EXISTS residence_lat double precision,
  ADD COLUMN IF NOT EXISTS residence_lng double precision,
  ADD COLUMN IF NOT EXISTS photo_url text;

CREATE TABLE IF NOT EXISTS public.student_authorized_pickups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  relationship text,
  phone text,
  document_id text,
  photo_url text,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_authorized_pickups_student_idx
  ON public.student_authorized_pickups (student_id);

ALTER TABLE public.student_authorized_pickups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School staff manage authorized pickups" ON public.student_authorized_pickups;
CREATE POLICY "School staff manage authorized pickups"
ON public.student_authorized_pickups FOR ALL TO authenticated
USING (school_id = public.get_my_school())
WITH CHECK (school_id = public.get_my_school());

DROP POLICY IF EXISTS "Parents manage own children pickups" ON public.student_authorized_pickups;
CREATE POLICY "Parents manage own children pickups"
ON public.student_authorized_pickups FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_id AND s.parent_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_id AND s.parent_id = auth.uid()
  )
);

-- ─── 3. Documentos académicos + QR público ─────────────────────────────────

CREATE TABLE IF NOT EXISTS public.academic_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  doc_type text NOT NULL
    CHECK (doc_type IN (
      'declaration_with_grades',
      'declaration_without_grades',
      'certificate',
      'transfer_guide',
      'school_pass',
      'student_card'
    )),
  title text NOT NULL,
  body_text text,
  academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE SET NULL,
  classroom_id uuid REFERENCES public.classrooms(id) ON DELETE SET NULL,
  issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  verify_code text NOT NULL UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  pdf_url text,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS academic_documents_school_idx
  ON public.academic_documents (school_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS academic_documents_student_idx
  ON public.academic_documents (student_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS academic_documents_verify_idx
  ON public.academic_documents (verify_code);

ALTER TABLE public.academic_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School staff manage academic documents" ON public.academic_documents;
CREATE POLICY "School staff manage academic documents"
ON public.academic_documents FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_admin())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_admin());

DROP POLICY IF EXISTS "Parents read own children academic docs" ON public.academic_documents;
CREATE POLICY "Parents read own children academic docs"
ON public.academic_documents FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_id AND s.parent_id = auth.uid()
  )
);

CREATE OR REPLACE FUNCTION public.verify_academic_document(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _doc public.academic_documents%ROWTYPE;
  _student_name text;
  _school_name text;
  _school_logo text;
BEGIN
  IF p_code IS NULL OR length(trim(p_code)) < 6 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO _doc
  FROM public.academic_documents
  WHERE upper(trim(verify_code)) = upper(trim(p_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT full_name INTO _student_name FROM public.students WHERE id = _doc.student_id;
  SELECT name, logo_url INTO _school_name, _school_logo FROM public.schools WHERE id = _doc.school_id;

  RETURN jsonb_build_object(
    'valid', (_doc.revoked_at IS NULL),
    'revoked', (_doc.revoked_at IS NOT NULL),
    'verify_code', _doc.verify_code,
    'doc_type', _doc.doc_type,
    'title', _doc.title,
    'body_text', _doc.body_text,
    'issued_at', _doc.issued_at,
    'student_name', _student_name,
    'school_name', _school_name,
    'school_logo', _school_logo,
    'payload', _doc.payload
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_academic_document(text) TO anon, authenticated;

-- ─── 4. Promoção em lote + gate de dívidas ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.student_has_overdue_fees(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.student_fees sf
    WHERE sf.student_id = p_student_id
      AND COALESCE(sf.is_paid, false) = false
      AND sf.due_date < CURRENT_DATE
  )
  OR EXISTS (
    SELECT 1
    FROM public.enrollment_fees ef
    WHERE ef.student_id = p_student_id
      AND COALESCE(ef.is_paid, false) = false
      AND ef.due_date IS NOT NULL
      AND ef.due_date < CURRENT_DATE
  );
$$;

GRANT EXECUTE ON FUNCTION public.student_has_overdue_fees(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.batch_promote_enrollments(
  p_from_year_id uuid,
  p_to_year_id uuid,
  p_items jsonb,
  p_block_debtors boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _item jsonb;
  _student_id uuid;
  _classroom_id uuid;
  _created int := 0;
  _skipped_debt int := 0;
  _skipped_dup int := 0;
  _errors jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.auth_is_school_admin() THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;

  _school_id := public.get_my_school();
  IF _school_id IS NULL THEN
    RAISE EXCEPTION 'Sem escola';
  END IF;

  IF p_from_year_id IS NULL OR p_to_year_id IS NULL THEN
    RAISE EXCEPTION 'Anos letivos obrigatórios';
  END IF;

  FOR _item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb))
  LOOP
    _student_id := NULLIF(_item->>'student_id', '')::uuid;
    _classroom_id := NULLIF(_item->>'classroom_id', '')::uuid;

    IF _student_id IS NULL OR _classroom_id IS NULL THEN
      _errors := _errors || jsonb_build_array(jsonb_build_object('error', 'item inválido', 'item', _item));
      CONTINUE;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.students s WHERE s.id = _student_id AND s.school_id = _school_id
    ) THEN
      _errors := _errors || jsonb_build_array(jsonb_build_object('student_id', _student_id, 'error', 'aluno inválido'));
      CONTINUE;
    END IF;

    IF p_block_debtors AND public.student_has_overdue_fees(_student_id) THEN
      _skipped_debt := _skipped_debt + 1;
      CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.student_id = _student_id AND e.academic_year_id = p_to_year_id
    ) THEN
      _skipped_dup := _skipped_dup + 1;
      CONTINUE;
    END IF;

    -- Only promote if had enrollment in from year (preferably approved)
    IF NOT EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.student_id = _student_id
        AND e.academic_year_id = p_from_year_id
        AND e.status = 'ACTIVE'
    ) THEN
      _errors := _errors || jsonb_build_array(jsonb_build_object(
        'student_id', _student_id, 'error', 'sem matrícula activa no ano de origem'
      ));
      CONTINUE;
    END IF;

    INSERT INTO public.enrollments (student_id, classroom_id, academic_year_id, status, enrolled_at)
    VALUES (_student_id, _classroom_id, p_to_year_id, 'ACTIVE', CURRENT_DATE);

    UPDATE public.students SET classroom_id = _classroom_id WHERE id = _student_id;

    _created := _created + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'created', _created,
    'skipped_debtors', _skipped_debt,
    'skipped_duplicates', _skipped_dup,
    'errors', _errors
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.batch_promote_enrollments(uuid, uuid, jsonb, boolean)
  TO authenticated;

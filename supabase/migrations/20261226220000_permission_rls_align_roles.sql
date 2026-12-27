-- Align RLS helpers and policies with real school roles.
-- Apply this migration on the remote Edukamba project; this workspace cannot push it.

-- ─── Helpers ────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.auth_is_school_leadership()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT
      CASE
        WHEN p.role = 'SUPER_ADMIN'::public.user_role THEN p.support_context_school_id IS NOT NULL
        ELSE p.role = ANY (ARRAY['ADMIN'::public.user_role, 'DIRECTOR'::public.user_role])
      END
    FROM public.profiles p
    WHERE p.id = auth.uid()
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.auth_is_academic_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_is_school_leadership()
    OR COALESCE(public.get_auth_role(), 'STUDENT'::public.user_role) = 'SECRETARY'::public.user_role;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_manage_material()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_is_academic_staff()
    OR COALESCE(public.get_auth_role(), 'STUDENT'::public.user_role) = ANY (
      ARRAY['LIBRARIAN'::public.user_role, 'STOCK_MANAGER'::public.user_role]
    );
$$;

CREATE OR REPLACE FUNCTION public.auth_can_manage_leads()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_is_academic_staff()
    OR COALESCE(public.get_auth_role(), 'STUDENT'::public.user_role) = 'RECEPTIONIST'::public.user_role;
$$;

-- Academic managers: no longer treat librarian, stock, receptionist or treasurer as school admin.
CREATE OR REPLACE FUNCTION public.auth_is_school_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_is_academic_staff();
$$;

CREATE OR REPLACE FUNCTION public.auth_is_school_admin_or_teacher()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_is_school_admin()
    OR COALESCE(public.get_auth_role(), 'STUDENT'::public.user_role) = 'TEACHER'::public.user_role;
$$;

CREATE OR REPLACE FUNCTION public.auth_teacher_assigned_to_classroom(p_classroom_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_classroom_id IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.classrooms c
      WHERE c.id = p_classroom_id
        AND c.school_id = public.get_my_school()
        AND c.homeroom_teacher_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.schedules s
      WHERE s.classroom_id = p_classroom_id
        AND s.teacher_id = auth.uid()
        AND s.school_id = public.get_my_school()
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.auth_grade_in_my_school(p_student_id uuid, p_assessment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    WHERE s.id = p_student_id
      AND s.school_id = public.get_my_school()
  )
  OR EXISTS (
    SELECT 1
    FROM public.assessments a
    WHERE a.id = p_assessment_id
      AND a.school_id = public.get_my_school()
  );
$$;

-- Permissions matrix is managed by leadership only.
DROP POLICY IF EXISTS "Admins manage role permissions" ON public.role_permissions;
CREATE POLICY "Admins manage role permissions"
ON public.role_permissions FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_leadership())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_leadership());

DROP POLICY IF EXISTS "Admins manage user permissions" ON public.user_permissions;
CREATE POLICY "Admins manage user permissions"
ON public.user_permissions FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_leadership())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_school_leadership());

-- ─── Material: librarian / stock keep stock writes ──────────────────────────

DROP POLICY IF EXISTS "Admins can insert materials" ON public.materials;
CREATE POLICY "Admins can insert materials"
ON public.materials FOR INSERT TO authenticated
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_material());

DROP POLICY IF EXISTS "Admins can update materials" ON public.materials;
CREATE POLICY "Admins can update materials"
ON public.materials FOR UPDATE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_material())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_material());

DROP POLICY IF EXISTS "Admins can delete materials" ON public.materials;
CREATE POLICY "Admins can delete materials"
ON public.materials FOR DELETE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_material());

DROP POLICY IF EXISTS "Requester or admin can update material requests" ON public.material_requests;
CREATE POLICY "Requester or admin can update material requests"
ON public.material_requests FOR UPDATE TO authenticated
USING (
  school_id = public.get_my_school()
  AND (
    public.auth_can_manage_material()
    OR (requester_id = auth.uid() AND status = 'pendente')
  )
)
WITH CHECK (
  school_id = public.get_my_school()
  AND (
    public.auth_can_manage_material()
    OR (requester_id = auth.uid() AND status = 'pendente')
  )
);

DROP POLICY IF EXISTS "Requester or admin can delete material requests" ON public.material_requests;
CREATE POLICY "Requester or admin can delete material requests"
ON public.material_requests FOR DELETE TO authenticated
USING (
  school_id = public.get_my_school()
  AND (
    public.auth_can_manage_material()
    OR (requester_id = auth.uid() AND status = 'pendente')
  )
);

DROP POLICY IF EXISTS "Admins can delete deliveries" ON public.material_request_deliveries;
CREATE POLICY "Admins can delete deliveries"
ON public.material_request_deliveries FOR DELETE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_material());

-- ─── Website / leads ────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "School admins manage their website" ON public.school_websites;
CREATE POLICY "School admins manage their website"
ON public.school_websites FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_academic_staff())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_academic_staff());

DROP POLICY IF EXISTS "School staff manage leads" ON public.school_leads;
CREATE POLICY "School staff manage leads"
ON public.school_leads FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_leads())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_leads());

-- ─── Finance leftovers that still required literal ADMIN ─────────────────────

DROP POLICY IF EXISTS "Admins can insert fee rules" ON public.fee_rules;
CREATE POLICY "Admins can insert fee rules"
ON public.fee_rules FOR INSERT TO authenticated
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can update fee rules" ON public.fee_rules;
CREATE POLICY "Admins can update fee rules"
ON public.fee_rules FOR UPDATE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can delete fee rules" ON public.fee_rules;
CREATE POLICY "Admins can delete fee rules"
ON public.fee_rules FOR DELETE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can insert student fees" ON public.student_fees;
CREATE POLICY "Admins can insert student fees"
ON public.student_fees FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_fees.student_id AND s.school_id = public.get_my_school()
  )
  AND public.auth_can_manage_school_payments()
);

DROP POLICY IF EXISTS "Admins can update student fees" ON public.student_fees;
CREATE POLICY "Admins can update student fees"
ON public.student_fees FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_fees.student_id AND s.school_id = public.get_my_school()
  )
  AND public.auth_can_manage_school_payments()
);

DROP POLICY IF EXISTS "Admins can delete student fees" ON public.student_fees;
CREATE POLICY "Admins can delete student fees"
ON public.student_fees FOR DELETE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = student_fees.student_id AND s.school_id = public.get_my_school()
  )
  AND public.auth_can_manage_school_payments()
);

DROP POLICY IF EXISTS "Admins can manage expense categories" ON public.expense_categories;
CREATE POLICY "Admins can manage expense categories"
ON public.expense_categories FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can insert expenses" ON public.expenses;
CREATE POLICY "Admins can insert expenses"
ON public.expenses FOR INSERT TO authenticated
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can update expenses" ON public.expenses;
CREATE POLICY "Admins can update expenses"
ON public.expenses FOR UPDATE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can delete expenses" ON public.expenses;
CREATE POLICY "Admins can delete expenses"
ON public.expenses FOR DELETE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can insert recurring expenses" ON public.recurring_expenses;
CREATE POLICY "Admins can insert recurring expenses"
ON public.recurring_expenses FOR INSERT TO authenticated
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can update recurring expenses" ON public.recurring_expenses;
CREATE POLICY "Admins can update recurring expenses"
ON public.recurring_expenses FOR UPDATE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins can delete recurring expenses" ON public.recurring_expenses;
CREATE POLICY "Admins can delete recurring expenses"
ON public.recurring_expenses FOR DELETE TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins manage routes" ON public.transport_routes;
CREATE POLICY "Admins manage routes"
ON public.transport_routes FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins manage stops" ON public.transport_stops;
CREATE POLICY "Admins manage stops"
ON public.transport_stops FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "Admins manage transport enrollments" ON public.transport_enrollments;
CREATE POLICY "Admins manage transport enrollments"
ON public.transport_enrollments FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

-- ─── Close school-member FOR ALL on billing / treasury / academic extras ─────

DROP POLICY IF EXISTS "School manage billing_items" ON public.billing_items;
CREATE POLICY "School manage billing_items"
ON public.billing_items FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage payment_billing_items" ON public.payment_billing_items;
CREATE POLICY "School manage payment_billing_items"
ON public.payment_billing_items FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage pos terminals" ON public.pos_terminals;
CREATE POLICY "School manage pos terminals"
ON public.pos_terminals FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage scholarships" ON public.scholarships;
CREATE POLICY "School manage scholarships"
ON public.scholarships FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage payment tenders" ON public.payment_tenders;
CREATE POLICY "School manage payment tenders"
ON public.payment_tenders FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage debt agreements" ON public.debt_agreements;
CREATE POLICY "School manage debt agreements"
ON public.debt_agreements FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage debt installments" ON public.debt_agreement_installments;
CREATE POLICY "School manage debt installments"
ON public.debt_agreement_installments FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage collection outbox" ON public.collection_message_outbox;
CREATE POLICY "School manage collection outbox"
ON public.collection_message_outbox FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage cash sessions" ON public.cash_sessions;
CREATE POLICY "School manage cash sessions"
ON public.cash_sessions FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
WITH CHECK (school_id = public.get_my_school() AND public.auth_can_manage_school_payments());

DROP POLICY IF EXISTS "School manage student credit ledger" ON public.student_credit_ledger;
CREATE POLICY "School manage student credit ledger"
ON public.student_credit_ledger FOR ALL TO authenticated
USING (
  (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
  OR public.get_auth_role()::text = 'SUPER_ADMIN'
)
WITH CHECK (
  (school_id = public.get_my_school() AND public.auth_can_manage_school_payments())
  OR public.get_auth_role()::text = 'SUPER_ADMIN'
);

DROP POLICY IF EXISTS "School manage course specialties" ON public.course_specialties;
CREATE POLICY "School manage course specialties"
ON public.course_specialties FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_academic_staff())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_academic_staff());

DROP POLICY IF EXISTS "School manage curriculum matrix" ON public.curriculum_matrix;
CREATE POLICY "School manage curriculum matrix"
ON public.curriculum_matrix FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_academic_staff())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_academic_staff());

-- ─── Documents ──────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "documents_read" ON public.documents;
CREATE POLICY "documents_read"
ON public.documents FOR SELECT TO authenticated
USING (school_id = public.get_my_school());

DROP POLICY IF EXISTS "documents_write" ON public.documents;
CREATE POLICY "documents_write"
ON public.documents FOR ALL TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_academic_staff())
WITH CHECK (school_id = public.get_my_school() AND public.auth_is_academic_staff());

DROP POLICY IF EXISTS "document_requests_read" ON public.document_requests;
CREATE POLICY "document_requests_read"
ON public.document_requests FOR SELECT TO authenticated
USING (
  recipient_profile_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_requests.document_id
      AND d.school_id = public.get_my_school()
      AND public.auth_is_academic_staff()
  )
  OR EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = document_requests.student_id
      AND s.parent_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "document_requests_write" ON public.document_requests;
CREATE POLICY "document_requests_write"
ON public.document_requests FOR ALL TO authenticated
USING (
  public.auth_is_academic_staff()
  AND EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_requests.document_id
      AND d.school_id = public.get_my_school()
  )
)
WITH CHECK (
  public.auth_is_academic_staff()
  AND EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_requests.document_id
      AND d.school_id = public.get_my_school()
  )
);

DROP POLICY IF EXISTS "Recipients update own document requests" ON public.document_requests;
CREATE POLICY "Recipients update own document requests"
ON public.document_requests FOR UPDATE TO authenticated
USING (recipient_profile_id = auth.uid())
WITH CHECK (recipient_profile_id = auth.uid());

-- ─── Grades ─────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "Grades viewable by relevant parties" ON public.grades;
CREATE POLICY "Grades viewable by relevant parties"
ON public.grades FOR SELECT TO authenticated
USING (
  public.auth_grade_in_my_school(student_id, assessment_id)
  AND (
    public.auth_is_school_admin()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
    OR (
      public.get_auth_role() = 'STUDENT'::public.user_role
      AND student_id IN (SELECT s.id FROM public.students s WHERE s.user_id = auth.uid())
    )
    OR student_id IN (SELECT s.id FROM public.students s WHERE s.parent_id = auth.uid())
  )
);

DROP POLICY IF EXISTS "Teachers can insert grades" ON public.grades;
DROP POLICY IF EXISTS "Admins can insert grades" ON public.grades;
CREATE POLICY "Teachers can insert grades"
ON public.grades FOR INSERT TO authenticated
WITH CHECK (
  public.auth_grade_in_my_school(student_id, assessment_id)
  AND (
    public.auth_is_school_admin()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
);

DROP POLICY IF EXISTS "Teachers can update grades" ON public.grades;
CREATE POLICY "Teachers can update grades"
ON public.grades FOR UPDATE TO authenticated
USING (
  public.auth_grade_in_my_school(student_id, assessment_id)
  AND (
    public.auth_is_school_admin()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
)
WITH CHECK (
  public.auth_grade_in_my_school(student_id, assessment_id)
  AND (
    public.auth_is_school_admin()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
);

DROP POLICY IF EXISTS "Teachers can delete grades" ON public.grades;
CREATE POLICY "Teachers can delete grades"
ON public.grades FOR DELETE TO authenticated
USING (
  public.auth_grade_in_my_school(student_id, assessment_id)
  AND (
    public.auth_is_school_admin()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
);

-- ─── Attendance: teachers only their classrooms ──────────────────────────────

DROP POLICY IF EXISTS "Admins and teachers can insert attendance" ON public.attendance;
CREATE POLICY "Admins and teachers can insert attendance"
ON public.attendance FOR INSERT TO authenticated
WITH CHECK (
  school_id = public.get_my_school()
  AND (
    public.auth_is_school_admin()
    OR (
      public.get_auth_role() = 'TEACHER'::public.user_role
      AND public.auth_teacher_assigned_to_classroom(classroom_id)
    )
  )
);

DROP POLICY IF EXISTS "Admins and teachers can update attendance" ON public.attendance;
CREATE POLICY "Admins and teachers can update attendance"
ON public.attendance FOR UPDATE TO authenticated
USING (
  school_id = public.get_my_school()
  AND (
    public.auth_is_school_admin()
    OR (
      public.get_auth_role() = 'TEACHER'::public.user_role
      AND public.auth_teacher_assigned_to_classroom(classroom_id)
    )
  )
)
WITH CHECK (
  school_id = public.get_my_school()
  AND (
    public.auth_is_school_admin()
    OR (
      public.get_auth_role() = 'TEACHER'::public.user_role
      AND public.auth_teacher_assigned_to_classroom(classroom_id)
    )
  )
);

DROP POLICY IF EXISTS "Admins and teachers can delete attendance" ON public.attendance;
CREATE POLICY "Admins and teachers can delete attendance"
ON public.attendance FOR DELETE TO authenticated
USING (
  school_id = public.get_my_school()
  AND (
    public.auth_is_school_admin()
    OR (
      public.get_auth_role() = 'TEACHER'::public.user_role
      AND public.auth_teacher_assigned_to_classroom(classroom_id)
    )
  )
);

-- ─── Seed role_permissions from product defaults ─────────────────────────────

CREATE OR REPLACE FUNCTION public.default_role_module_permission(
  p_role public.user_role,
  p_module text
)
RETURNS TABLE (can_read boolean, can_write boolean, can_delete boolean)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_read boolean := false;
  v_write boolean := false;
  v_delete boolean := false;
BEGIN
  IF p_role IN ('ADMIN'::public.user_role, 'SUPER_ADMIN'::public.user_role) THEN
    v_read := true; v_write := true; v_delete := true;
  ELSIF p_role = 'DIRECTOR'::public.user_role THEN
    IF p_module = 'modulos' THEN
      v_read := false;
    ELSIF p_module = 'definicoes' THEN
      v_read := true;
    ELSE
      v_read := true; v_write := true; v_delete := true;
    END IF;
  ELSIF p_role = 'SECRETARY'::public.user_role THEN
    IF p_module IN ('alunos','turmas','cursos','disciplinas','horario','matriculas','pedidos','website','leads','cobrancas','documentos_fiscais') THEN
      v_read := true; v_write := true;
    ELSIF p_module IN ('modulos','transportes','timesheet','educadores') THEN
      v_read := false;
    ELSE
      v_read := true;
    END IF;
  ELSIF p_role = 'TREASURER'::public.user_role THEN
    IF p_module IN ('propinas','financas','cobrancas','documentos_fiscais','orcamentos','transportes','refeicoes') THEN
      v_read := true; v_write := true;
    ELSIF p_module IN ('alunos','matriculas','material','definicoes') THEN
      v_read := true;
    END IF;
  ELSIF p_role IN ('STOCK_MANAGER'::public.user_role, 'LIBRARIAN'::public.user_role) THEN
    IF p_module = 'material' THEN
      v_read := true; v_write := true;
    ELSIF p_module IN ('alunos','professores') THEN
      v_read := true;
    END IF;
  ELSIF p_role = 'RECEPTIONIST'::public.user_role THEN
    IF p_module IN ('leads','pedidos') THEN
      v_read := true; v_write := true;
    ELSIF p_module IN ('horario','eventos','professores','alunos','website') THEN
      v_read := true;
    END IF;
  ELSIF p_role = 'TEACHER'::public.user_role THEN
    IF p_module IN ('alunos','turmas','avaliacoes','notas','presencas','horario','material','pedidos','eventos','educadores','documentos','refeicoes','extracurriculares','transportes','matriculas') THEN
      v_read := true;
      v_write := p_module IN ('avaliacoes','presencas','eventos','material');
    END IF;
  ELSIF p_role = 'PARENT'::public.user_role THEN
    v_read := p_module IN ('alunos','avaliacoes','notas','horario','disciplinas','matriculas','eventos','propinas','presencas','material','professores','extracurriculares','transportes','refeicoes','documentos','reclamacoes');
  ELSIF p_role = 'STUDENT'::public.user_role THEN
    v_read := p_module IN ('avaliacoes','notas','horario','disciplinas','presencas','eventos','material','documentos');
  ELSE
    v_read := true;
  END IF;

  can_read := v_read;
  can_write := v_write;
  can_delete := v_delete;
  RETURN NEXT;
END;
$$;

INSERT INTO public.role_permissions (school_id, role, module, can_read, can_write, can_delete)
SELECT s.id, r.role, m.module, d.can_read, d.can_write, d.can_delete
FROM public.schools s
CROSS JOIN (
  VALUES
    ('DIRECTOR'::public.user_role),
    ('SECRETARY'::public.user_role),
    ('TREASURER'::public.user_role),
    ('LIBRARIAN'::public.user_role),
    ('STOCK_MANAGER'::public.user_role),
    ('RECEPTIONIST'::public.user_role),
    ('TEACHER'::public.user_role),
    ('PARENT'::public.user_role),
    ('STUDENT'::public.user_role)
) AS r(role)
CROSS JOIN (
  VALUES
    ('professores'),('alunos'),('matriculas'),('cursos'),('turmas'),('disciplinas'),
    ('educadores'),('presencas'),('horario'),('avaliacoes'),('notas'),('eventos'),
    ('propinas'),('cobrancas'),('documentos_fiscais'),('extracurriculares'),('transportes'),
    ('refeicoes'),('pedidos'),('material'),('documentos'),('financas'),('orcamentos'),
    ('relatorios'),('website'),('leads'),('modulos'),('definicoes')
) AS m(module)
CROSS JOIN LATERAL public.default_role_module_permission(r.role, m.module) d
ON CONFLICT (school_id, role, module) DO NOTHING;

-- Replace cloned ADMIN rows and other legacy full-access staff matrices.
-- UPDATE cannot reference the target alias inside FROM, so defaults come from a subquery.
UPDATE public.role_permissions rp
SET
  can_read = d.can_read,
  can_write = d.can_write,
  can_delete = d.can_delete
FROM (
  SELECT src.id, def.can_read, def.can_write, def.can_delete
  FROM public.role_permissions src
  CROSS JOIN LATERAL public.default_role_module_permission(src.role, src.module) def
) d
WHERE rp.id = d.id
  AND rp.role IN (
    'SECRETARY'::public.user_role,
    'TREASURER'::public.user_role,
    'LIBRARIAN'::public.user_role,
    'STOCK_MANAGER'::public.user_role,
    'RECEPTIONIST'::public.user_role
  )
  AND rp.can_read = true
  AND rp.can_write = true
  AND rp.can_delete = true;

UPDATE public.role_permissions rp
SET
  can_read = d.can_read,
  can_write = d.can_write,
  can_delete = d.can_delete
FROM (
  SELECT src.id, def.can_read, def.can_write, def.can_delete
  FROM public.role_permissions src
  CROSS JOIN LATERAL public.default_role_module_permission(src.role, src.module) def
) d
WHERE rp.id = d.id
  AND rp.role = 'TEACHER'::public.user_role
  AND rp.can_read = true
  AND rp.can_delete = false
  AND rp.can_write = (rp.module IN ('avaliacoes','presencas','eventos','material'));

UPDATE public.role_permissions
SET can_read = false, can_write = false, can_delete = false
WHERE role = 'PARENT'::public.user_role
  AND module IN ('cobrancas', 'documentos_fiscais');

UPDATE public.role_permissions rp
SET can_read = true
FROM (
  SELECT src.id, def.can_read
  FROM public.role_permissions src
  CROSS JOIN LATERAL public.default_role_module_permission(src.role, src.module) def
) d
WHERE rp.id = d.id
  AND rp.role = 'DIRECTOR'::public.user_role
  AND rp.module = 'definicoes'
  AND rp.can_read = false
  AND d.can_read = true;

UPDATE public.role_permissions rp
SET
  can_read = d.can_read,
  can_write = d.can_write,
  can_delete = d.can_delete
FROM (
  SELECT src.id, def.can_read, def.can_write, def.can_delete
  FROM public.role_permissions src
  CROSS JOIN LATERAL public.default_role_module_permission(src.role, src.module) def
) d
WHERE rp.id = d.id
  AND rp.role = 'SECRETARY'::public.user_role
  AND rp.module IN ('cobrancas', 'documentos_fiscais', 'financas', 'definicoes');

-- ─── Keep operational staff able to read the school directory ────────────────

CREATE OR REPLACE FUNCTION public.auth_is_school_operational_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_is_academic_staff()
    OR COALESCE(public.get_auth_role(), 'STUDENT'::public.user_role) = ANY (
      ARRAY[
        'TREASURER'::public.user_role,
        'LIBRARIAN'::public.user_role,
        'STOCK_MANAGER'::public.user_role,
        'RECEPTIONIST'::public.user_role
      ]
    );
$$;

DROP POLICY IF EXISTS "School operational staff can view students" ON public.students;
CREATE POLICY "School operational staff can view students"
ON public.students FOR SELECT TO authenticated
USING (
  school_id = public.get_my_school()
  AND public.auth_is_school_operational_staff()
);

-- ─── Material requests / deliveries for librarian and stock ──────────────────

DROP POLICY IF EXISTS "Teachers and admins can create material requests" ON public.material_requests;
CREATE POLICY "Teachers and admins can create material requests"
ON public.material_requests FOR INSERT TO authenticated
WITH CHECK (
  school_id = public.get_my_school()
  AND (
    public.auth_can_manage_material()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
);

DROP POLICY IF EXISTS "Admins and teachers can insert deliveries" ON public.material_request_deliveries;
CREATE POLICY "Admins and teachers can insert deliveries"
ON public.material_request_deliveries FOR INSERT TO authenticated
WITH CHECK (
  school_id = public.get_my_school()
  AND (
    public.auth_can_manage_material()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
);

DROP POLICY IF EXISTS "Admins and teachers can update deliveries" ON public.material_request_deliveries;
CREATE POLICY "Admins and teachers can update deliveries"
ON public.material_request_deliveries FOR UPDATE TO authenticated
USING (
  school_id = public.get_my_school()
  AND (
    public.auth_can_manage_material()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
)
WITH CHECK (
  school_id = public.get_my_school()
  AND (
    public.auth_can_manage_material()
    OR public.get_auth_role() = 'TEACHER'::public.user_role
  )
);

-- ─── Remaining ADMIN-only fee targeting and payment prefs ────────────────────

DROP POLICY IF EXISTS "Admins manage fee rule classrooms" ON public.fee_rule_classrooms;
CREATE POLICY "Admins manage fee rule classrooms"
ON public.fee_rule_classrooms FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.fee_rules fr
    WHERE fr.id = fee_rule_id AND fr.school_id = public.get_my_school()
  )
  AND public.auth_can_manage_school_payments()
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.fee_rules fr
    WHERE fr.id = fee_rule_id AND fr.school_id = public.get_my_school()
  )
  AND public.auth_can_manage_school_payments()
);

DROP POLICY IF EXISTS "Admins manage fee rule students" ON public.fee_rule_students;
CREATE POLICY "Admins manage fee rule students"
ON public.fee_rule_students FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.fee_rules fr
    WHERE fr.id = fee_rule_id AND fr.school_id = public.get_my_school()
  )
  AND public.auth_can_manage_school_payments()
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.fee_rules fr
    WHERE fr.id = fee_rule_id AND fr.school_id = public.get_my_school()
  )
  AND public.auth_can_manage_school_payments()
);

DROP POLICY IF EXISTS "School payment prefs insert by admin staff" ON public.school_payment_prefs;
CREATE POLICY "School payment prefs insert by admin staff"
ON public.school_payment_prefs FOR INSERT TO authenticated
WITH CHECK (
  school_id = public.get_my_school()
  AND public.auth_can_manage_school_payments()
);

DROP POLICY IF EXISTS "School payment prefs update by admin staff" ON public.school_payment_prefs;
CREATE POLICY "School payment prefs update by admin staff"
ON public.school_payment_prefs FOR UPDATE TO authenticated
USING (
  school_id = public.get_my_school()
  AND public.auth_can_manage_school_payments()
)
WITH CHECK (
  school_id = public.get_my_school()
  AND public.auth_can_manage_school_payments()
);

-- ─── Recipients can create their own document request to sign ────────────────

DROP POLICY IF EXISTS "Recipients insert own document requests" ON public.document_requests;
CREATE POLICY "Recipients insert own document requests"
ON public.document_requests FOR INSERT TO authenticated
WITH CHECK (
  recipient_profile_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_requests.document_id
      AND d.school_id = public.get_my_school()
  )
);

CREATE OR REPLACE FUNCTION public.merge_school_leads(
  p_keep_id uuid,
  p_merge_ids uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _school_id uuid;
  _keep public.school_leads%ROWTYPE;
  _other public.school_leads%ROWTYPE;
  _merge_ids uuid[];
  _status_rank int;
  _best_status text;
  _best_rank int := -1;
  _notes text;
  _extra text;
  _id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  IF NOT public.auth_can_manage_leads() THEN
    RAISE EXCEPTION 'Sem permissão para mesclar leads';
  END IF;

  IF p_keep_id IS NULL THEN
    RAISE EXCEPTION 'Lead principal em falta';
  END IF;

  _merge_ids := ARRAY(
    SELECT DISTINCT x
    FROM unnest(COALESCE(p_merge_ids, ARRAY[]::uuid[])) AS x
    WHERE x IS NOT NULL AND x <> p_keep_id
  );

  IF COALESCE(array_length(_merge_ids, 1), 0) < 1 THEN
    RAISE EXCEPTION 'Seleccione pelo menos um lead para fundir no principal';
  END IF;

  SELECT * INTO _keep
  FROM public.school_leads
  WHERE id = p_keep_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead principal não encontrado';
  END IF;

  _school_id := public.get_my_school();
  IF _school_id IS NULL OR _keep.school_id <> _school_id THEN
    RAISE EXCEPTION 'Lead fora da escola actual';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.school_leads l
    WHERE l.id = ANY (_merge_ids)
      AND l.school_id <> _keep.school_id
  ) THEN
    RAISE EXCEPTION 'Todos os leads têm de ser da mesma escola';
  END IF;

  IF (
    SELECT count(*)::int
    FROM public.school_leads l
    WHERE l.id = ANY (_merge_ids)
  ) <> array_length(_merge_ids, 1) THEN
    RAISE EXCEPTION 'Um ou mais leads a mesclar não existem';
  END IF;

  _notes := COALESCE(_keep.notes, '');
  _best_status := _keep.status;
  _best_rank := CASE _keep.status
    WHEN 'matriculado' THEN 5
    WHEN 'pre_matricula' THEN 4
    WHEN 'visita_agendada' THEN 3
    WHEN 'contactado' THEN 2
    WHEN 'novo' THEN 1
    WHEN 'perdido' THEN 0
    ELSE 1
  END;

  FOREACH _id IN ARRAY _merge_ids
  LOOP
    SELECT * INTO _other
    FROM public.school_leads
    WHERE id = _id
    FOR UPDATE;

    IF _keep.parent_email IS NULL AND _other.parent_email IS NOT NULL THEN
      _keep.parent_email := _other.parent_email;
    END IF;
    IF _keep.student_name IS NULL AND _other.student_name IS NOT NULL THEN
      _keep.student_name := _other.student_name;
    END IF;
    IF _keep.desired_grade IS NULL AND _other.desired_grade IS NOT NULL THEN
      _keep.desired_grade := _other.desired_grade;
    END IF;
    IF _keep.desired_shift IS NULL AND _other.desired_shift IS NOT NULL THEN
      _keep.desired_shift := _other.desired_shift;
    END IF;
    IF _keep.preferred_visit_date IS NULL AND _other.preferred_visit_date IS NOT NULL THEN
      _keep.preferred_visit_date := _other.preferred_visit_date;
    END IF;
    IF _keep.assigned_to IS NULL AND _other.assigned_to IS NOT NULL THEN
      _keep.assigned_to := _other.assigned_to;
    END IF;
    IF _keep.utm_source IS NULL AND _other.utm_source IS NOT NULL THEN
      _keep.utm_source := _other.utm_source;
    END IF;
    IF _keep.welcome_message IS NULL AND _other.welcome_message IS NOT NULL THEN
      _keep.welcome_message := _other.welcome_message;
    END IF;
    IF length(trim(COALESCE(_keep.parent_name, ''))) < 2 AND length(trim(COALESCE(_other.parent_name, ''))) >= 2 THEN
      _keep.parent_name := _other.parent_name;
    END IF;
    IF length(trim(COALESCE(_keep.parent_phone, ''))) < 8 AND length(trim(COALESCE(_other.parent_phone, ''))) >= 8 THEN
      _keep.parent_phone := _other.parent_phone;
    END IF;

    _status_rank := CASE _other.status
      WHEN 'matriculado' THEN 5
      WHEN 'pre_matricula' THEN 4
      WHEN 'visita_agendada' THEN 3
      WHEN 'contactado' THEN 2
      WHEN 'novo' THEN 1
      WHEN 'perdido' THEN 0
      ELSE 1
    END;
    IF _status_rank > _best_rank THEN
      _best_rank := _status_rank;
      _best_status := _other.status;
    END IF;

    _extra := trim(COALESCE(_other.notes, ''));
    IF length(_extra) > 0 AND position(_extra IN _notes) = 0 THEN
      IF length(trim(_notes)) > 0 THEN
        _notes := trim(_notes) || E'\n\n--- mesclado (' || to_char(_other.created_at, 'YYYY-MM-DD') || ') ---\n' || _extra;
      ELSE
        _notes := _extra;
      END IF;
    END IF;

    _extra := format(
      'Fonte %s · %s · %s',
      COALESCE(_other.source, '?'),
      COALESCE(_other.parent_phone, ''),
      to_char(_other.created_at, 'YYYY-MM-DD HH24:MI')
    );
    IF position(_extra IN _notes) = 0 THEN
      IF length(trim(_notes)) > 0 THEN
        _notes := trim(_notes) || E'\n' || _extra;
      ELSE
        _notes := _extra;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.school_leads
  SET
    parent_name = _keep.parent_name,
    parent_phone = _keep.parent_phone,
    parent_email = _keep.parent_email,
    student_name = _keep.student_name,
    desired_grade = _keep.desired_grade,
    desired_shift = _keep.desired_shift,
    preferred_visit_date = _keep.preferred_visit_date,
    notes = nullif(trim(_notes), ''),
    status = _best_status,
    assigned_to = _keep.assigned_to,
    utm_source = _keep.utm_source,
    welcome_message = _keep.welcome_message,
    updated_at = now()
  WHERE id = p_keep_id;

  UPDATE public.applications
  SET lead_id = p_keep_id, updated_at = now()
  WHERE lead_id = ANY (_merge_ids);

  DELETE FROM public.school_leads
  WHERE id = ANY (_merge_ids);

  RETURN p_keep_id;
END;
$$;

-- Reset cloned full-access teacher rows and leftover all-read teacher modules.
UPDATE public.role_permissions rp
SET
  can_read = d.can_read,
  can_write = d.can_write,
  can_delete = d.can_delete
FROM (
  SELECT src.id, def.can_read, def.can_write, def.can_delete
  FROM public.role_permissions src
  CROSS JOIN LATERAL public.default_role_module_permission(src.role, src.module) def
) d
WHERE rp.id = d.id
  AND rp.role = 'TEACHER'::public.user_role
  AND rp.can_read = true
  AND rp.can_write = true
  AND rp.can_delete = true;

UPDATE public.role_permissions rp
SET
  can_read = d.can_read,
  can_write = d.can_write,
  can_delete = d.can_delete
FROM (
  SELECT src.id, def.can_read, def.can_write, def.can_delete
  FROM public.role_permissions src
  CROSS JOIN LATERAL public.default_role_module_permission(src.role, src.module) def
) d
WHERE rp.id = d.id
  AND rp.role = 'TEACHER'::public.user_role
  AND rp.can_read = true
  AND d.can_read = false;

UPDATE public.role_permissions rp
SET
  can_read = true,
  can_write = false,
  can_delete = false
WHERE rp.role = 'DIRECTOR'::public.user_role
  AND rp.module = 'definicoes';

UPDATE public.role_permissions
SET can_read = true, can_write = false, can_delete = false
WHERE role = 'STUDENT'::public.user_role
  AND module = 'documentos';

GRANT EXECUTE ON FUNCTION public.auth_is_school_leadership() TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_is_academic_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_manage_material() TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_manage_leads() TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_is_school_operational_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_teacher_assigned_to_classroom(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_grade_in_my_school(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.default_role_module_permission(public.user_role, text) TO authenticated;

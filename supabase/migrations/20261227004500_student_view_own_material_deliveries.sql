-- Alunos vêem se já trouxeram o material pedido pelo professor.
DROP POLICY IF EXISTS "Deliveries viewable by school members" ON public.material_request_deliveries;
CREATE POLICY "Deliveries viewable by school members"
ON public.material_request_deliveries FOR SELECT TO authenticated
USING (
  school_id = public.get_my_school()
  AND (
    public.auth_is_school_admin_or_teacher()
    OR student_id IN (SELECT s.id FROM public.students s WHERE s.parent_id = auth.uid())
    OR student_id IN (SELECT s.id FROM public.students s WHERE s.user_id = auth.uid())
  )
);

-- Professores deixam de ter Transporte, Refeições e Extracurriculares.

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
    IF p_module IN ('alunos','turmas','avaliacoes','notas','presencas','horario','material','pedidos','eventos','educadores','documentos','matriculas') THEN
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

UPDATE public.role_permissions
SET can_read = false, can_write = false, can_delete = false
WHERE role = 'TEACHER'::public.user_role
  AND module IN ('transportes', 'refeicoes', 'extracurriculares');

UPDATE public.user_permissions up
SET can_read = false, can_write = false, can_delete = false
FROM public.profiles p
WHERE up.user_id = p.id
  AND p.role = 'TEACHER'::public.user_role
  AND up.module IN ('transportes', 'refeicoes', 'extracurriculares');

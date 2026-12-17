-- Encarregados/alunos: permitir leitura de notas (e módulos da bottom nav)
-- quando role_permissions ficou com can_read=false pelos defaults antigos.
UPDATE public.role_permissions
SET can_read = true
WHERE role = 'PARENT'
  AND module IN (
    'notas',
    'horario',
    'presencas',
    'disciplinas',
    'matriculas',
    'material',
    'professores',
    'extracurriculares',
    'transportes',
    'refeicoes',
    'reclamacoes'
  )
  AND COALESCE(can_read, false) = false;

UPDATE public.role_permissions
SET can_read = true
WHERE role = 'STUDENT'
  AND module IN (
    'notas',
    'horario',
    'presencas',
    'disciplinas',
    'avaliacoes',
    'material',
    'documentos'
  )
  AND COALESCE(can_read, false) = false;

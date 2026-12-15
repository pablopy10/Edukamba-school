-- Promoção: validar turma de destino no ano novo e nunca alterar a matrícula/turma do ano de origem.
-- O histórico do ano anterior permanece nas enrollments (classroom_id + academic_year_id).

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

  IF p_from_year_id = p_to_year_id THEN
    RAISE EXCEPTION 'Ano de origem e destino devem ser diferentes';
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

    -- Destino tem de ser turma do ano novo (nunca reutilizar / mover turma do ano antigo)
    IF NOT EXISTS (
      SELECT 1
      FROM public.classrooms c
      WHERE c.id = _classroom_id
        AND c.school_id = _school_id
        AND c.academic_year_id = p_to_year_id
    ) THEN
      _errors := _errors || jsonb_build_array(jsonb_build_object(
        'student_id', _student_id,
        'classroom_id', _classroom_id,
        'error', 'turma de destino inválida para o ano de destino'
      ));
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

    -- Matrícula activa no ano de origem (fica intacta — histórico da turma antiga)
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

    -- Ponteiro "turma actual" do aluno; não altera enrollments do ano anterior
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

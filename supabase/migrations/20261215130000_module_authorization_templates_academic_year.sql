-- Autorizações por ano letivo: cada formulário fica associado a um academic_year_id.

ALTER TABLE public.module_authorization_templates
  ADD COLUMN IF NOT EXISTS academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE CASCADE;

-- Backfill a partir das turmas destinatárias (mesmo ano letivo das classrooms).
UPDATE public.module_authorization_templates t
SET academic_year_id = sub.year_id
FROM (
  SELECT
    t2.id AS template_id,
    (
      SELECT c.academic_year_id
      FROM public.classrooms c
      WHERE c.id = ANY (COALESCE(t2.recipient_classroom_ids, ARRAY[]::uuid[]))
        AND c.academic_year_id IS NOT NULL
      LIMIT 1
    ) AS year_id
  FROM public.module_authorization_templates t2
  WHERE t2.academic_year_id IS NULL
) sub
WHERE t.id = sub.template_id
  AND sub.year_id IS NOT NULL;

-- Restantes: ano activo da escola, senão o mais recente.
UPDATE public.module_authorization_templates t
SET academic_year_id = COALESCE(
  (
    SELECT ay.id
    FROM public.academic_years ay
    WHERE ay.school_id = t.school_id
      AND COALESCE(ay.is_active, false) = true
    ORDER BY ay.start_date DESC NULLS LAST
    LIMIT 1
  ),
  (
    SELECT ay.id
    FROM public.academic_years ay
    WHERE ay.school_id = t.school_id
    ORDER BY ay.start_date DESC NULLS LAST, ay.created_at DESC NULLS LAST
    LIMIT 1
  )
)
WHERE t.academic_year_id IS NULL;

-- Só tornar NOT NULL se todas as linhas tiverem ano (escolas sem anos letivos ficam nullable).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.module_authorization_templates
    WHERE academic_year_id IS NULL
  ) THEN
    ALTER TABLE public.module_authorization_templates
      ALTER COLUMN academic_year_id SET NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_mod_auth_templates_school_module_year
  ON public.module_authorization_templates (school_id, module, academic_year_id);

COMMENT ON COLUMN public.module_authorization_templates.academic_year_id IS
  'Ano letivo a que pertence o formulário de autorização; a UI filtra pelo ano seleccionado.';

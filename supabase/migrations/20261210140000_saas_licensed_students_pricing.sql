-- Subscrição Edukamba: alunos acordados + preços por ciclo (AOA).
-- Anual: 1000 Kz/aluno · Semestral: 1200 Kz/aluno
-- A cobrança usa licensed_students (não o total real de alunos), alterável só na renovação.

ALTER TABLE public.saas_subscriptions
  ADD COLUMN IF NOT EXISTS licensed_students integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'saas_subscriptions_licensed_students_check'
  ) THEN
    ALTER TABLE public.saas_subscriptions
      ADD CONSTRAINT saas_subscriptions_licensed_students_check
      CHECK (licensed_students IS NULL OR licensed_students >= 1);
  END IF;
END $$;

COMMENT ON COLUMN public.saas_subscriptions.licensed_students IS
  'Número de alunos acordados na activação/renovação; base da cobrança SaaS até à próxima renovação.';

CREATE OR REPLACE FUNCTION public.generate_school_invoices(_school_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sub RECORD;
  _student_count INTEGER;
  _price NUMERIC;
  _total NUMERIC;
  _now DATE := CURRENT_DATE;
  _year INT := EXTRACT(YEAR FROM CURRENT_DATE)::int;
  _semester INT;
  _cycle_key TEXT;
  _invoice_count INTEGER := 0;
  _i INT;
  _issue DATE;
  _due DATE;
  _num TEXT;
  _suffix TEXT;
BEGIN
  SELECT * INTO _sub FROM public.saas_subscriptions WHERE school_id = _school_id;
  IF _sub IS NULL OR COALESCE(_sub.status, 'ACTIVE') <> 'ACTIVE' THEN
    RETURN 0;
  END IF;

  -- Base de cobrança: alunos acordados; fallback para contagem real se ainda não definido
  IF _sub.licensed_students IS NOT NULL AND _sub.licensed_students >= 1 THEN
    _student_count := _sub.licensed_students;
  ELSE
    SELECT COUNT(*) INTO _student_count FROM public.students WHERE school_id = _school_id;
    IF _student_count = 0 THEN _student_count := 1; END IF;
  END IF;

  IF COALESCE(_sub.billing_cycle, 'ANNUAL') = 'ANNUAL' THEN
    _price := COALESCE(NULLIF(_sub.price_per_student, 0), 1000);
    _total := _price * _student_count;
    _cycle_key := _year::text || '-A';
    IF _sub.last_generated_cycle_key = _cycle_key THEN RETURN 0; END IF;

    _suffix := substr(_school_id::text, 1, 4);
    _num := 'INV-' || _year::text || '-' || _suffix || '-A';
    _issue := make_date(_year, 1, 10);
    _due := _issue + INTERVAL '30 days';

    IF NOT EXISTS (
      SELECT 1 FROM public.school_invoices
      WHERE school_id = _school_id AND cycle_key = _cycle_key
    ) THEN
      INSERT INTO public.school_invoices (
        school_id, invoice_number, amount, currency,
        issue_date, due_date, status, description, cycle_key
      ) VALUES (
        _school_id, _num, _total, 'AOA',
        _issue, _due, 'pending',
        'Subscrição anual Edukamba ' || _year::text || ' (' || _student_count || ' alunos × ' || _price::text || ' Kz)',
        _cycle_key
      );
      _invoice_count := 1;
    END IF;

    UPDATE public.saas_subscriptions SET last_generated_cycle_key = _cycle_key WHERE id = _sub.id;
  ELSE
    -- Semestral: preço por aluno por semestre (não metade do anual)
    _price := COALESCE(NULLIF(_sub.price_per_student, 0), 1200);
    _total := _price * _student_count;
    FOR _i IN 1..2 LOOP
      _semester := _i;
      _cycle_key := _year::text || '-S' || _semester::text;
      IF _sub.last_generated_cycle_key = _cycle_key THEN CONTINUE; END IF;

      _suffix := substr(_school_id::text, 1, 4);
      _num := 'INV-' || _year::text || '-' || _suffix || '-S' || _semester::text;
      _issue := CASE WHEN _semester = 1 THEN make_date(_year, 1, 10) ELSE make_date(_year, 7, 10) END;
      _due := _issue + INTERVAL '30 days';

      IF NOT EXISTS (
        SELECT 1 FROM public.school_invoices
        WHERE school_id = _school_id AND cycle_key = _cycle_key
      ) THEN
        INSERT INTO public.school_invoices (
          school_id, invoice_number, amount, currency,
          issue_date, due_date, status, description, cycle_key
        ) VALUES (
          _school_id, _num, _total, 'AOA',
          _issue, _due, 'pending',
          'Subscrição semestral Edukamba ' || _year::text || ' - S' || _semester::text
            || ' (' || _student_count || ' alunos × ' || _price::text || ' Kz)',
          _cycle_key
        );
        _invoice_count := _invoice_count + 1;
      END IF;
    END LOOP;

    UPDATE public.saas_subscriptions SET last_generated_cycle_key = _year::text || '-S2' WHERE id = _sub.id;
  END IF;

  RETURN _invoice_count;
END;
$$;

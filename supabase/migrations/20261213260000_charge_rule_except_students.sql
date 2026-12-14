-- Excepto: excluir alunos da geração de cobranças por regra (propinas + domínio).

-- ---- Tables -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_rule_except_students (
  fee_rule_id uuid NOT NULL REFERENCES public.fee_rules(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  PRIMARY KEY (fee_rule_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_fee_rule_except_students_student ON public.fee_rule_except_students(student_id);

CREATE TABLE IF NOT EXISTS public.activity_charge_rule_except_students (
  charge_rule_id uuid NOT NULL REFERENCES public.activity_charge_rules(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  PRIMARY KEY (charge_rule_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_activity_charge_rule_except_students_student
  ON public.activity_charge_rule_except_students(student_id);

CREATE TABLE IF NOT EXISTS public.transport_charge_rule_except_students (
  charge_rule_id uuid NOT NULL REFERENCES public.transport_charge_rules(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  PRIMARY KEY (charge_rule_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_transport_charge_rule_except_students_student
  ON public.transport_charge_rule_except_students(student_id);

CREATE TABLE IF NOT EXISTS public.meal_charge_rule_except_students (
  charge_rule_id uuid NOT NULL REFERENCES public.meal_charge_rules(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  PRIMARY KEY (charge_rule_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_meal_charge_rule_except_students_student
  ON public.meal_charge_rule_except_students(student_id);

CREATE TABLE IF NOT EXISTS public.event_charge_rule_except_students (
  charge_rule_id uuid NOT NULL REFERENCES public.event_charge_rules(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  PRIMARY KEY (charge_rule_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_event_charge_rule_except_students_student
  ON public.event_charge_rule_except_students(student_id);

-- ---- RLS (espelha *_charge_rule_students / fee_rule_students) ---------------
ALTER TABLE public.fee_rule_except_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_charge_rule_except_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_charge_rule_except_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_charge_rule_except_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_charge_rule_except_students ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Fee rule except students viewable by school" ON public.fee_rule_except_students;
CREATE POLICY "Fee rule except students viewable by school"
  ON public.fee_rule_except_students FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.fee_rules fr
      WHERE fr.id = fee_rule_id AND fr.school_id = public.get_my_school()
    )
  );

DROP POLICY IF EXISTS "Finance manages fee rule except students" ON public.fee_rule_except_students;
CREATE POLICY "Finance manages fee rule except students"
  ON public.fee_rule_except_students FOR ALL TO authenticated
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

DROP POLICY IF EXISTS "Activity charge rule except students viewable" ON public.activity_charge_rule_except_students;
CREATE POLICY "Activity charge rule except students viewable"
  ON public.activity_charge_rule_except_students FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.activity_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
  );

DROP POLICY IF EXISTS "Finance manages activity charge rule except students" ON public.activity_charge_rule_except_students;
CREATE POLICY "Finance manages activity charge rule except students"
  ON public.activity_charge_rule_except_students FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.activity_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.activity_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  );

DROP POLICY IF EXISTS "Transport charge rule except students viewable" ON public.transport_charge_rule_except_students;
CREATE POLICY "Transport charge rule except students viewable"
  ON public.transport_charge_rule_except_students FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.transport_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
  );

DROP POLICY IF EXISTS "Finance manages transport charge rule except students" ON public.transport_charge_rule_except_students;
CREATE POLICY "Finance manages transport charge rule except students"
  ON public.transport_charge_rule_except_students FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.transport_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.transport_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  );

DROP POLICY IF EXISTS "Meal charge rule except students viewable" ON public.meal_charge_rule_except_students;
CREATE POLICY "Meal charge rule except students viewable"
  ON public.meal_charge_rule_except_students FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.meal_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
  );

DROP POLICY IF EXISTS "Finance manages meal charge rule except students" ON public.meal_charge_rule_except_students;
CREATE POLICY "Finance manages meal charge rule except students"
  ON public.meal_charge_rule_except_students FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.meal_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.meal_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  );

DROP POLICY IF EXISTS "Event charge rule except students viewable" ON public.event_charge_rule_except_students;
CREATE POLICY "Event charge rule except students viewable"
  ON public.event_charge_rule_except_students FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.event_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
  );

DROP POLICY IF EXISTS "Finance manages event charge rule except students" ON public.event_charge_rule_except_students;
CREATE POLICY "Finance manages event charge rule except students"
  ON public.event_charge_rule_except_students FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.event_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.event_charge_rules r
      WHERE r.id = charge_rule_id AND r.school_id = public.get_my_school()
    )
    AND public.auth_can_manage_school_payments()
  );

-- ---- Resolvers: ignorar regras onde o aluno está em Excepto -----------------
CREATE OR REPLACE FUNCTION public.resolve_fee_rule_id_for_student(
  _student_id uuid,
  _academic_year_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _rule_id uuid;
BEGIN
  SELECT s.id, s.school_id, s.classroom_id, c.grade_level
  INTO _student
  FROM public.students s
  LEFT JOIN public.classrooms c ON c.id = s.classroom_id
  WHERE s.id = _student_id;

  IF _student IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT fr.id INTO _rule_id
  FROM public.fee_rules fr
  INNER JOIN public.fee_rule_students fs ON fs.fee_rule_id = fr.id AND fs.student_id = _student_id
  WHERE fr.school_id = _student.school_id
    AND (fr.academic_year_id IS NULL OR fr.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.fee_rule_except_students x
      WHERE x.fee_rule_id = fr.id AND x.student_id = _student_id
    )
  ORDER BY (fr.academic_year_id IS NOT NULL) DESC, fr.created_at DESC
  LIMIT 1;

  IF _rule_id IS NOT NULL THEN
    RETURN _rule_id;
  END IF;

  IF _student.classroom_id IS NOT NULL THEN
    SELECT fr.id INTO _rule_id
    FROM public.fee_rules fr
    INNER JOIN public.fee_rule_classrooms fc ON fc.fee_rule_id = fr.id AND fc.classroom_id = _student.classroom_id
    WHERE fr.school_id = _student.school_id
      AND (fr.academic_year_id IS NULL OR fr.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.fee_rule_except_students x
        WHERE x.fee_rule_id = fr.id AND x.student_id = _student_id
      )
    ORDER BY (fr.academic_year_id IS NOT NULL) DESC, fr.created_at DESC
    LIMIT 1;

    IF _rule_id IS NOT NULL THEN
      RETURN _rule_id;
    END IF;
  END IF;

  IF _student.grade_level IS NOT NULL THEN
    SELECT fr.id INTO _rule_id
    FROM public.fee_rules fr
    WHERE fr.school_id = _student.school_id
      AND fr.target_scope = 'grade_level'
      AND fr.grade_level = _student.grade_level
      AND (fr.academic_year_id IS NULL OR fr.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.fee_rule_except_students x
        WHERE x.fee_rule_id = fr.id AND x.student_id = _student_id
      )
    ORDER BY (fr.academic_year_id IS NOT NULL) DESC, fr.created_at DESC
    LIMIT 1;
  END IF;

  RETURN _rule_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_transport_charge_rule_id_for_student(
  _student_id uuid,
  _route_id uuid,
  _academic_year_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _rule_id uuid;
BEGIN
  SELECT s.id, s.school_id, s.classroom_id INTO _student FROM public.students s WHERE s.id = _student_id;
  IF _student IS NULL THEN RETURN NULL; END IF;

  SELECT r.id INTO _rule_id
  FROM public.transport_charge_rules r
  INNER JOIN public.transport_charge_rule_students rs ON rs.charge_rule_id = r.id AND rs.student_id = _student_id
  WHERE r.school_id = _student.school_id AND r.route_id = _route_id
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.transport_charge_rule_except_students x
      WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
    )
  ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;
  IF _rule_id IS NOT NULL THEN RETURN _rule_id; END IF;

  IF _student.classroom_id IS NOT NULL THEN
    SELECT r.id INTO _rule_id
    FROM public.transport_charge_rules r
    INNER JOIN public.transport_charge_rule_classrooms rc ON rc.charge_rule_id = r.id AND rc.classroom_id = _student.classroom_id
    WHERE r.school_id = _student.school_id AND r.route_id = _route_id
      AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.transport_charge_rule_except_students x
        WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
      )
    ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;
    IF _rule_id IS NOT NULL THEN RETURN _rule_id; END IF;
  END IF;

  SELECT r.id INTO _rule_id
  FROM public.transport_charge_rules r
  WHERE r.school_id = _student.school_id AND r.route_id = _route_id AND r.target_scope = 'all_enrolled'
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.transport_charge_rule_except_students x
      WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
    )
  ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;

  RETURN _rule_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_activity_charge_rule_id_for_student(
  _student_id uuid,
  _activity_id uuid,
  _academic_year_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _rule_id uuid;
BEGIN
  SELECT s.id, s.school_id, s.classroom_id INTO _student FROM public.students s WHERE s.id = _student_id;
  IF _student IS NULL THEN RETURN NULL; END IF;

  SELECT r.id INTO _rule_id
  FROM public.activity_charge_rules r
  INNER JOIN public.activity_charge_rule_students rs ON rs.charge_rule_id = r.id AND rs.student_id = _student_id
  WHERE r.school_id = _student.school_id AND r.activity_id = _activity_id
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.activity_charge_rule_except_students x
      WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
    )
  ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;
  IF _rule_id IS NOT NULL THEN RETURN _rule_id; END IF;

  IF _student.classroom_id IS NOT NULL THEN
    SELECT r.id INTO _rule_id
    FROM public.activity_charge_rules r
    INNER JOIN public.activity_charge_rule_classrooms rc ON rc.charge_rule_id = r.id AND rc.classroom_id = _student.classroom_id
    WHERE r.school_id = _student.school_id AND r.activity_id = _activity_id
      AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.activity_charge_rule_except_students x
        WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
      )
    ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;
    IF _rule_id IS NOT NULL THEN RETURN _rule_id; END IF;
  END IF;

  SELECT r.id INTO _rule_id
  FROM public.activity_charge_rules r
  WHERE r.school_id = _student.school_id AND r.activity_id = _activity_id AND r.target_scope = 'all_enrolled'
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.activity_charge_rule_except_students x
      WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
    )
  ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;

  RETURN _rule_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_meal_charge_rule_id_for_student(
  _student_id uuid,
  _meal_program_id uuid,
  _academic_year_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _student record;
  _rule_id uuid;
BEGIN
  SELECT s.id, s.school_id, s.classroom_id INTO _student FROM public.students s WHERE s.id = _student_id;
  IF _student IS NULL THEN RETURN NULL; END IF;

  SELECT r.id INTO _rule_id
  FROM public.meal_charge_rules r
  INNER JOIN public.meal_charge_rule_students rs ON rs.charge_rule_id = r.id AND rs.student_id = _student_id
  WHERE r.school_id = _student.school_id AND r.meal_program_id = _meal_program_id
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.meal_charge_rule_except_students x
      WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
    )
  ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;
  IF _rule_id IS NOT NULL THEN RETURN _rule_id; END IF;

  IF _student.classroom_id IS NOT NULL THEN
    SELECT r.id INTO _rule_id
    FROM public.meal_charge_rules r
    INNER JOIN public.meal_charge_rule_classrooms rc ON rc.charge_rule_id = r.id AND rc.classroom_id = _student.classroom_id
    WHERE r.school_id = _student.school_id AND r.meal_program_id = _meal_program_id
      AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.meal_charge_rule_except_students x
        WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
      )
    ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;
    IF _rule_id IS NOT NULL THEN RETURN _rule_id; END IF;
  END IF;

  SELECT r.id INTO _rule_id
  FROM public.meal_charge_rules r
  WHERE r.school_id = _student.school_id AND r.meal_program_id = _meal_program_id AND r.target_scope = 'all_enrolled'
    AND (r.academic_year_id IS NULL OR r.academic_year_id IS NOT DISTINCT FROM _academic_year_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.meal_charge_rule_except_students x
      WHERE x.charge_rule_id = r.id AND x.student_id = _student_id
    )
  ORDER BY (r.academic_year_id IS NOT NULL) DESC, r.created_at DESC LIMIT 1;

  RETURN _rule_id;
END;
$$;

-- Backfill propinas: excluir Excepto
CREATE OR REPLACE FUNCTION public.backfill_recurring_charges_for_fee_rule(_fee_rule_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _rule record;
  _year record;
  _student_id uuid;
  _created integer := 0;
  _period integer;
  _due_date date;
BEGIN
  SELECT * INTO _rule FROM public.fee_rules WHERE id = _fee_rule_id;
  IF _rule IS NULL OR _rule.academic_year_id IS NULL THEN RETURN 0; END IF;
  SELECT * INTO _year FROM public.academic_years WHERE id = _rule.academic_year_id;
  IF _year IS NULL THEN RETURN 0; END IF;

  FOR _student_id IN
    SELECT DISTINCT s.id
    FROM public.students s
    WHERE s.school_id = _rule.school_id
      AND NOT EXISTS (
        SELECT 1 FROM public.fee_rule_except_students x
        WHERE x.fee_rule_id = _rule.id AND x.student_id = s.id
      )
      AND (
        (
          _rule.target_scope = 'students'
          AND EXISTS (
            SELECT 1 FROM public.fee_rule_students fs
            WHERE fs.fee_rule_id = _rule.id AND fs.student_id = s.id
          )
        )
        OR (
          _rule.target_scope = 'classrooms'
          AND s.classroom_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.fee_rule_classrooms fc
            INNER JOIN public.classrooms c ON c.id = fc.classroom_id
            WHERE fc.fee_rule_id = _rule.id
              AND fc.classroom_id = s.classroom_id
              AND c.academic_year_id = _rule.academic_year_id
          )
        )
        OR (
          _rule.target_scope = 'grade_level'
          AND _rule.grade_level IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.classrooms c
            WHERE c.id = s.classroom_id
              AND c.academic_year_id = _rule.academic_year_id
              AND c.grade_level = _rule.grade_level
          )
        )
      )
  LOOP
    FOR _period IN 0..GREATEST(0, COALESCE(_rule.months_count, 1) - 1) LOOP
      _due_date := public.charge_rule_period_due_date(
        _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
        _period, _rule.recurrence, _rule.due_day
      );
      IF _due_date IS NULL THEN CONTINUE; END IF;
      IF NOT public.charge_rule_period_is_due_now(_due_date, _rule.generate_all_upfront) THEN CONTINUE; END IF;
      _created := _created + public.generate_student_fee_for_rule_period(
        _student_id, _rule.academic_year_id, _fee_rule_id, _period
      );
    END LOOP;
  END LOOP;

  RETURN _created;
END;
$$;

-- Backfill domínio: excluir Excepto
CREATE OR REPLACE FUNCTION public.backfill_recurring_charges_for_domain_rule(
  _domain text,
  _charge_rule_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _rule record;
  _year record;
  _enrollment_id uuid;
  _student_id uuid;
  _entity_id uuid;
  _created integer := 0;
  _period integer;
  _due_date date;
  _year_id uuid;
BEGIN
  IF _domain = 'activity' THEN
    SELECT r.*, r.activity_id AS entity_id INTO _rule FROM public.activity_charge_rules r WHERE r.id = _charge_rule_id;
  ELSIF _domain = 'transport' THEN
    SELECT r.*, r.route_id AS entity_id INTO _rule FROM public.transport_charge_rules r WHERE r.id = _charge_rule_id;
  ELSIF _domain = 'meal' THEN
    SELECT r.*, r.meal_program_id AS entity_id INTO _rule FROM public.meal_charge_rules r WHERE r.id = _charge_rule_id;
  ELSE
    RETURN 0;
  END IF;

  IF _rule IS NULL THEN RETURN 0; END IF;
  _entity_id := _rule.entity_id;
  _year_id := _rule.academic_year_id;
  IF _year_id IS NULL THEN
    SELECT id INTO _year_id FROM public.academic_years
    WHERE school_id = _rule.school_id AND is_active = true ORDER BY start_date DESC LIMIT 1;
  END IF;
  IF _year_id IS NULL THEN RETURN 0; END IF;
  SELECT * INTO _year FROM public.academic_years WHERE id = _year_id;
  IF _year IS NULL THEN RETURN 0; END IF;

  FOR _enrollment_id, _student_id IN
    SELECT e.id, e.student_id
    FROM (
      SELECT te.id, te.student_id, te.school_id, te.route_id AS entity_id
      FROM public.transport_enrollments te WHERE _domain = 'transport'
      UNION ALL
      SELECT me.id, me.student_id, me.school_id, me.meal_program_id AS entity_id
      FROM public.meal_enrollments me WHERE _domain = 'meal' AND COALESCE(me.status, '') = 'ACTIVE'
      UNION ALL
      SELECT ae.id, ae.student_id, ae.school_id, ae.activity_id AS entity_id
      FROM public.extracurricular_enrollments ae WHERE _domain = 'activity'
    ) e
    INNER JOIN public.students s ON s.id = e.student_id
    WHERE e.school_id = _rule.school_id
      AND e.entity_id = _entity_id
      AND NOT (
        (_domain = 'activity' AND EXISTS (
          SELECT 1 FROM public.activity_charge_rule_except_students x
          WHERE x.charge_rule_id = _rule.id AND x.student_id = e.student_id
        ))
        OR (_domain = 'transport' AND EXISTS (
          SELECT 1 FROM public.transport_charge_rule_except_students x
          WHERE x.charge_rule_id = _rule.id AND x.student_id = e.student_id
        ))
        OR (_domain = 'meal' AND EXISTS (
          SELECT 1 FROM public.meal_charge_rule_except_students x
          WHERE x.charge_rule_id = _rule.id AND x.student_id = e.student_id
        ))
      )
      AND (
        _rule.target_scope = 'all_enrolled'
        OR (
          _rule.target_scope = 'students'
          AND (
            (_domain = 'activity' AND EXISTS (
              SELECT 1 FROM public.activity_charge_rule_students rs
              WHERE rs.charge_rule_id = _rule.id AND rs.student_id = e.student_id
            ))
            OR (_domain = 'transport' AND EXISTS (
              SELECT 1 FROM public.transport_charge_rule_students rs
              WHERE rs.charge_rule_id = _rule.id AND rs.student_id = e.student_id
            ))
            OR (_domain = 'meal' AND EXISTS (
              SELECT 1 FROM public.meal_charge_rule_students rs
              WHERE rs.charge_rule_id = _rule.id AND rs.student_id = e.student_id
            ))
          )
        )
        OR (
          _rule.target_scope = 'classrooms'
          AND s.classroom_id IS NOT NULL
          AND (
            (_domain = 'activity' AND EXISTS (
              SELECT 1 FROM public.activity_charge_rule_classrooms rc
              INNER JOIN public.classrooms c ON c.id = rc.classroom_id
              WHERE rc.charge_rule_id = _rule.id AND rc.classroom_id = s.classroom_id
                AND (c.academic_year_id IS NULL OR c.academic_year_id = _year_id)
            ))
            OR (_domain = 'transport' AND EXISTS (
              SELECT 1 FROM public.transport_charge_rule_classrooms rc
              INNER JOIN public.classrooms c ON c.id = rc.classroom_id
              WHERE rc.charge_rule_id = _rule.id AND rc.classroom_id = s.classroom_id
                AND (c.academic_year_id IS NULL OR c.academic_year_id = _year_id)
            ))
            OR (_domain = 'meal' AND EXISTS (
              SELECT 1 FROM public.meal_charge_rule_classrooms rc
              INNER JOIN public.classrooms c ON c.id = rc.classroom_id
              WHERE rc.charge_rule_id = _rule.id AND rc.classroom_id = s.classroom_id
                AND (c.academic_year_id IS NULL OR c.academic_year_id = _year_id)
            ))
          )
        )
      )
  LOOP
    FOR _period IN 0..GREATEST(0, COALESCE(_rule.months_count, 1) - 1) LOOP
      _due_date := public.charge_rule_period_due_date(
        _rule.billing_start_date, _rule.start_month, _year.start_date, _year.end_date,
        _period, _rule.recurrence, _rule.due_day
      );
      IF _due_date IS NULL THEN CONTINUE; END IF;
      IF NOT public.charge_rule_period_is_due_now(_due_date, _rule.generate_all_upfront) THEN CONTINUE; END IF;

      IF _domain = 'activity' THEN
        _created := _created + public.generate_activity_fee_for_rule_period(
          _student_id, _year_id, _charge_rule_id, _period
        );
      ELSIF _domain = 'transport' THEN
        _created := _created + public.generate_transport_fee_for_rule_period(
          _student_id, _year_id, _charge_rule_id, _period
        );
      ELSE
        _created := _created + public.generate_meal_fee_for_rule_period(
          _student_id, _year_id, _charge_rule_id, _period
        );
      END IF;
    END LOOP;
  END LOOP;

  RETURN _created;
END;
$$;

-- Eventos: Excepto na geração
CREATE OR REPLACE FUNCTION public.generate_event_fees(_event_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _evt RECORD;
  _rule RECORD;
  _due_date DATE;
  _last_day SMALLINT;
  _ins INTEGER := 0;
  _billing_year UUID;
BEGIN
  SELECT * INTO _evt FROM public.events WHERE id = _event_id;
  IF NOT FOUND OR _evt.school_id IS NULL THEN RETURN 0; END IF;

  IF upper(trim(coalesce(_evt.audience, ''))) = 'STAFF' THEN
    DELETE FROM public.event_fees ef WHERE ef.event_id = _event_id AND ef.is_paid = false;
    RETURN 0;
  END IF;

  SELECT r.* INTO _rule FROM public.event_charge_rules r WHERE r.event_id = _event_id LIMIT 1;
  IF NOT FOUND THEN
    DELETE FROM public.event_fees ef WHERE ef.event_id = _event_id AND ef.is_paid = false;
    RETURN 0;
  END IF;

  DELETE FROM public.event_fees ef WHERE ef.event_id = _event_id AND ef.is_paid = false;

  _billing_year := COALESCE(
    _rule.academic_year_id,
    (SELECT id FROM public.academic_years WHERE school_id = _evt.school_id AND is_active LIMIT 1)
  );

  _last_day := EXTRACT(DAY FROM (_evt.event_date::timestamp + INTERVAL '1 month - 1 day'))::SMALLINT;
  _due_date := make_date(
    EXTRACT(YEAR FROM _evt.event_date)::INT,
    EXTRACT(MONTH FROM _evt.event_date)::INT,
    LEAST(GREATEST(COALESCE(_rule.due_day, 10), 1), _last_day)
  );
  IF _due_date > _evt.event_date::date THEN
    _due_date := _evt.event_date::date;
  END IF;

  IF _rule.target_scope = 'students' THEN
    INSERT INTO public.event_fees (school_id, event_id, student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
    SELECT DISTINCT _evt.school_id, _evt.id, q.student_id, _billing_year, _rule.monthly_amount::numeric,
      _due_date, EXTRACT(MONTH FROM _evt.event_date)::INT, false
    FROM (
      SELECT s.id AS student_id
      FROM public.students s
      INNER JOIN public.event_audience_student_ids(_evt.school_id, _evt.audience) aud ON aud.student_id = s.id
      INNER JOIN public.event_charge_rule_students rs ON rs.student_id = s.id AND rs.charge_rule_id = _rule.id
      WHERE NOT EXISTS (
        SELECT 1 FROM public.event_charge_rule_except_students x
        WHERE x.charge_rule_id = _rule.id AND x.student_id = s.id
      )
    ) q;
    GET DIAGNOSTICS _ins = ROW_COUNT;
    RETURN _ins;
  END IF;

  IF _rule.target_scope = 'classrooms' THEN
    INSERT INTO public.event_fees (school_id, event_id, student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
    SELECT DISTINCT _evt.school_id, _evt.id, q.student_id, _billing_year, _rule.monthly_amount::numeric,
      _due_date, EXTRACT(MONTH FROM _evt.event_date)::INT, false
    FROM (
      SELECT s.id AS student_id
      FROM public.students s
      INNER JOIN public.event_audience_student_ids(_evt.school_id, _evt.audience) aud ON aud.student_id = s.id
      INNER JOIN public.event_charge_rule_classrooms rc ON rc.classroom_id = s.classroom_id AND rc.charge_rule_id = _rule.id
      WHERE NOT EXISTS (
        SELECT 1 FROM public.event_charge_rule_except_students x
        WHERE x.charge_rule_id = _rule.id AND x.student_id = s.id
      )
    ) q;
    GET DIAGNOSTICS _ins = ROW_COUNT;
    RETURN _ins;
  END IF;

  INSERT INTO public.event_fees (school_id, event_id, student_id, academic_year_id, amount_due, due_date, month_index, is_paid)
  SELECT DISTINCT _evt.school_id, _evt.id, q.student_id, _billing_year, _rule.monthly_amount::numeric,
    _due_date, EXTRACT(MONTH FROM _evt.event_date)::INT, false
  FROM (
    SELECT s.id AS student_id
    FROM public.students s
    INNER JOIN public.event_audience_student_ids(_evt.school_id, _evt.audience) aud ON aud.student_id = s.id
    WHERE NOT EXISTS (
      SELECT 1 FROM public.event_charge_rule_except_students x
      WHERE x.charge_rule_id = _rule.id AND x.student_id = s.id
    )
  ) q;

  GET DIAGNOSTICS _ins = ROW_COUNT;
  RETURN _ins;
END;
$$;

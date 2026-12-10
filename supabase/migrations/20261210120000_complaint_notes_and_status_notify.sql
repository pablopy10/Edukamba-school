-- Notas internas em reclamações + notificações ao reportador (estado e notas).
-- Link das notificações de insert passa a /reclamacoes.

CREATE TABLE IF NOT EXISTS public.complaint_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(trim(body)) > 0 AND char_length(body) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_complaint_notes_complaint
  ON public.complaint_notes (complaint_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_complaint_notes_school
  ON public.complaint_notes (school_id, created_at DESC);

ALTER TABLE public.complaint_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Complaint notes viewable by school members" ON public.complaint_notes;
CREATE POLICY "Complaint notes viewable by school members"
ON public.complaint_notes FOR SELECT
TO authenticated
USING (school_id = public.get_my_school());

DROP POLICY IF EXISTS "School admins can insert complaint notes" ON public.complaint_notes;
CREATE POLICY "School admins can insert complaint notes"
ON public.complaint_notes FOR INSERT
TO authenticated
WITH CHECK (
  school_id = public.get_my_school()
  AND author_id = auth.uid()
  AND public.auth_is_school_admin()
);

DROP POLICY IF EXISTS "School admins can delete complaint notes" ON public.complaint_notes;
CREATE POLICY "School admins can delete complaint notes"
ON public.complaint_notes FOR DELETE
TO authenticated
USING (school_id = public.get_my_school() AND public.auth_is_school_admin());

-- Fix insert notification link + keep target notified
CREATE OR REPLACE FUNCTION public.tg_notify_complaint()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _target_user_id uuid;
  _label text;
BEGIN
  IF NEW.target_student_id IS NOT NULL THEN
    SELECT parent_id INTO _target_user_id FROM public.students WHERE id = NEW.target_student_id;
  ELSIF NEW.target_profile_id IS NOT NULL THEN
    _target_user_id := NEW.target_profile_id;
  END IF;

  IF _target_user_id IS NULL THEN RETURN NEW; END IF;

  _label := CASE lower(NEW.kind) WHEN 'praise' THEN 'Elogio' WHEN 'compliment' THEN 'Elogio' ELSE 'Reclamação' END;

  PERFORM public.notify_user(
    _target_user_id, NEW.school_id, 'administrativo',
    _label || ' recebido: ' || NEW.subject,
    COALESCE(LEFT(NEW.description, 160), ''),
    '/reclamacoes', NEW.reporter_id, NULL
  );
  RETURN NEW;
END;
$$;

-- Notify reporter when status changes
CREATE OR REPLACE FUNCTION public.tg_notify_complaint_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _status_label text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.reporter_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.reporter_id = auth.uid() THEN
    RETURN NEW;
  END IF;

  IF public.notification_user_pref_enabled(NEW.reporter_id, 'complaint_update') IS FALSE THEN
    RETURN NEW;
  END IF;

  _status_label := CASE NEW.status
    WHEN 'OPEN' THEN 'Aberta'
    WHEN 'IN_REVIEW' THEN 'Em tratamento'
    WHEN 'RESOLVED' THEN 'Concluída'
    WHEN 'REJECTED' THEN 'Rejeitada'
    ELSE NEW.status
  END;

  PERFORM public.notify_user(
    NEW.reporter_id,
    NEW.school_id,
    'complaint_update',
    'Reclamação actualizada: ' || NEW.subject,
    'O estado passou para «' || _status_label || '».',
    '/reclamacoes?id=' || NEW.id::text,
    auth.uid(),
    NULL
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_complaint_status ON public.complaints;
CREATE TRIGGER trg_notify_complaint_status
AFTER UPDATE OF status ON public.complaints
FOR EACH ROW EXECUTE FUNCTION public.tg_notify_complaint_status();

-- Notify reporter when a staff note is added
CREATE OR REPLACE FUNCTION public.tg_notify_complaint_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _complaint public.complaints%ROWTYPE;
BEGIN
  SELECT * INTO _complaint FROM public.complaints WHERE id = NEW.complaint_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF _complaint.reporter_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF _complaint.reporter_id = NEW.author_id THEN
    RETURN NEW;
  END IF;

  IF public.notification_user_pref_enabled(_complaint.reporter_id, 'complaint_update') IS FALSE THEN
    RETURN NEW;
  END IF;

  PERFORM public.notify_user(
    _complaint.reporter_id,
    NEW.school_id,
    'complaint_update',
    'Nova nota na reclamação: ' || _complaint.subject,
    LEFT(NEW.body, 160),
    '/reclamacoes?id=' || NEW.complaint_id::text,
    NEW.author_id,
    NULL
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_complaint_note ON public.complaint_notes;
CREATE TRIGGER trg_notify_complaint_note
AFTER INSERT ON public.complaint_notes
FOR EACH ROW EXECUTE FUNCTION public.tg_notify_complaint_note();

REVOKE EXECUTE ON FUNCTION public.tg_notify_complaint_status() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tg_notify_complaint_note() FROM PUBLIC, anon, authenticated;

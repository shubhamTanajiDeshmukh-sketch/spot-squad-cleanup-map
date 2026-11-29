
CREATE TYPE public.app_role AS ENUM ('citizen','volunteer','admin');
CREATE TYPE public.report_status AS ENUM ('pending','verified','assigned','in_progress','cleaned','rejected');
CREATE TYPE public.task_status AS ENUM ('open','in_progress','completed','cancelled');
CREATE TYPE public.assignment_status AS ENUM ('assigned','accepted','declined','completed');
CREATE TYPE public.verification_status AS ENUM ('pending','approved','rejected');

CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

-- ROLES
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

CREATE POLICY "Own roles or admin can view" ON public.user_roles FOR SELECT TO authenticated
USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
-- No insert/update/delete policies: roles change only via trusted server code.

-- PROFILES
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  avatar_url text,
  city text,
  bio text,
  total_credits integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (display_name, avatar_url, city, bio) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own profile or admin can view" ON public.profiles FOR SELECT TO authenticated
USING (id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE TO authenticated
USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, left(coalesce(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1)), 80));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'citizen');
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- REPORTS
CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  description text CHECK (char_length(description) <= 2000),
  category text NOT NULL DEFAULT 'garbage',
  severity smallint NOT NULL DEFAULT 2 CHECK (severity BETWEEN 1 AND 5),
  image_url text,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  address text,
  status public.report_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_user_created_idx ON public.reports (user_id, created_at DESC);
CREATE INDEX reports_status_idx ON public.reports (status);
CREATE INDEX reports_location_idx ON public.reports (latitude, longitude);
CREATE TRIGGER reports_updated_at BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- VOLUNTEER TASKS
CREATE TABLE public.volunteer_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  title text NOT NULL,
  instructions text,
  scheduled_for timestamptz,
  max_volunteers smallint NOT NULL DEFAULT 5 CHECK (max_volunteers > 0),
  status public.task_status NOT NULL DEFAULT 'open',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX volunteer_tasks_report_idx ON public.volunteer_tasks (report_id);
CREATE INDEX volunteer_tasks_created_by_idx ON public.volunteer_tasks (created_by);
CREATE TRIGGER volunteer_tasks_updated_at BEFORE UPDATE ON public.volunteer_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- TASK ASSIGNMENTS
CREATE TABLE public.task_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.volunteer_tasks(id) ON DELETE CASCADE,
  volunteer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.assignment_status NOT NULL DEFAULT 'assigned',
  assigned_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, volunteer_id)
);
CREATE INDEX task_assignments_volunteer_idx ON public.task_assignments (volunteer_id, task_id);
CREATE TRIGGER task_assignments_updated_at BEFORE UPDATE ON public.task_assignments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- helpers for volunteer scoping (avoid policy recursion)
CREATE OR REPLACE FUNCTION public.my_task_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT task_id FROM public.task_assignments WHERE volunteer_id = auth.uid() AND status <> 'declined'
$$;
CREATE OR REPLACE FUNCTION public.my_assigned_report_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.report_id FROM public.volunteer_tasks t JOIN public.task_assignments a ON a.task_id = t.id
  WHERE a.volunteer_id = auth.uid() AND a.status <> 'declined'
$$;
REVOKE EXECUTE ON FUNCTION public.my_task_ids() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.my_assigned_report_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_task_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_assigned_report_ids() TO authenticated, service_role;

-- reports grants/policies
GRANT SELECT, INSERT, DELETE ON public.reports TO authenticated;
GRANT UPDATE (title, description, category, severity, image_url, latitude, longitude, address, status) ON public.reports TO authenticated;
GRANT ALL ON public.reports TO service_role;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner, assigned volunteer or admin can view reports" ON public.reports FOR SELECT TO authenticated
USING (user_id = (select auth.uid())
  OR id IN (SELECT public.my_assigned_report_ids())
  OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Citizens create own reports" ON public.reports FOR INSERT TO authenticated
WITH CHECK (user_id = (select auth.uid()) AND status = 'pending');
CREATE POLICY "Owner edits pending report or admin edits" ON public.reports FOR UPDATE TO authenticated
USING ((user_id = (select auth.uid()) AND status = 'pending') OR (select public.has_role((select auth.uid()), 'admin')))
WITH CHECK (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Owner deletes pending report or admin deletes" ON public.reports FOR DELETE TO authenticated
USING ((user_id = (select auth.uid()) AND status = 'pending') OR (select public.has_role((select auth.uid()), 'admin')));

CREATE OR REPLACE FUNCTION public.guard_report_status() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can change report status';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reports_guard_status BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION public.guard_report_status();

-- tasks grants/policies
GRANT SELECT, INSERT, UPDATE, DELETE ON public.volunteer_tasks TO authenticated;
GRANT ALL ON public.volunteer_tasks TO service_role;
ALTER TABLE public.volunteer_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Assigned volunteers or admin view tasks" ON public.volunteer_tasks FOR SELECT TO authenticated
USING (id IN (SELECT public.my_task_ids()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins create tasks" ON public.volunteer_tasks FOR INSERT TO authenticated
WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins update tasks" ON public.volunteer_tasks FOR UPDATE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'))) WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins delete tasks" ON public.volunteer_tasks FOR DELETE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')));

-- assignments grants/policies
GRANT SELECT, INSERT, DELETE ON public.task_assignments TO authenticated;
GRANT UPDATE (status) ON public.task_assignments TO authenticated;
GRANT ALL ON public.task_assignments TO service_role;
ALTER TABLE public.task_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Volunteer own or admin view assignments" ON public.task_assignments FOR SELECT TO authenticated
USING (volunteer_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins assign volunteers" ON public.task_assignments FOR INSERT TO authenticated
WITH CHECK ((select public.has_role((select auth.uid()), 'admin')) AND public.has_role(volunteer_id, 'volunteer'));
CREATE POLICY "Volunteer updates own status or admin" ON public.task_assignments FOR UPDATE TO authenticated
USING (volunteer_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')))
WITH CHECK (volunteer_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins remove assignments" ON public.task_assignments FOR DELETE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')));

-- CLEANUP VERIFICATIONS
CREATE TABLE public.cleanup_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.volunteer_tasks(id) ON DELETE CASCADE,
  submitted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  after_image_url text NOT NULL,
  notes text CHECK (char_length(notes) <= 1000),
  status public.verification_status NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, submitted_by)
);
CREATE INDEX cleanup_verifications_submitter_idx ON public.cleanup_verifications (submitted_by, created_at DESC);
CREATE INDEX cleanup_verifications_reviewer_idx ON public.cleanup_verifications (reviewed_by);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cleanup_verifications TO authenticated;
GRANT ALL ON public.cleanup_verifications TO service_role;
ALTER TABLE public.cleanup_verifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Submitter or admin view verifications" ON public.cleanup_verifications FOR SELECT TO authenticated
USING (submitted_by = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Assigned volunteer submits verification" ON public.cleanup_verifications FOR INSERT TO authenticated
WITH CHECK (submitted_by = (select auth.uid()) AND status = 'pending' AND reviewed_by IS NULL
  AND task_id IN (SELECT public.my_task_ids()));
CREATE POLICY "Admins review verifications" ON public.cleanup_verifications FOR UPDATE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'))) WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins delete verifications" ON public.cleanup_verifications FOR DELETE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')));

-- CIVIC CREDITS (ledger)
CREATE TABLE public.civic_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount <> 0),
  reason text NOT NULL,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, source_type, source_id)
);
CREATE INDEX civic_credits_user_idx ON public.civic_credits (user_id, created_at DESC);
GRANT SELECT ON public.civic_credits TO authenticated;
GRANT ALL ON public.civic_credits TO service_role;
ALTER TABLE public.civic_credits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own or admin view credits" ON public.civic_credits FOR SELECT TO authenticated
USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));
-- Credits are written only by trusted server code.

CREATE OR REPLACE FUNCTION public.apply_credit_total() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.profiles SET total_credits = total_credits + NEW.amount WHERE id = NEW.user_id;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.apply_credit_total() FROM public, anon, authenticated;
CREATE TRIGGER civic_credits_total AFTER INSERT ON public.civic_credits FOR EACH ROW EXECUTE FUNCTION public.apply_credit_total();

-- ACHIEVEMENTS
CREATE TABLE public.achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  code text NOT NULL,
  title text NOT NULL,
  description text,
  awarded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code)
);
GRANT SELECT ON public.achievements TO authenticated;
GRANT ALL ON public.achievements TO service_role;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own or admin view achievements" ON public.achievements FOR SELECT TO authenticated
USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));

-- NOTIFICATIONS
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON public.notifications (user_id, created_at DESC);
GRANT SELECT, DELETE ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own notifications view" ON public.notifications FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Own notifications mark read" ON public.notifications FOR UPDATE TO authenticated
USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Own notifications delete" ON public.notifications FOR DELETE TO authenticated USING (user_id = (select auth.uid()));

-- ADMIN ACTIVITY
CREATE TABLE public.admin_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_table text,
  target_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_activity_admin_idx ON public.admin_activity (admin_id, created_at DESC);
GRANT SELECT, INSERT ON public.admin_activity TO authenticated;
GRANT ALL ON public.admin_activity TO service_role;
ALTER TABLE public.admin_activity ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins view activity" ON public.admin_activity FOR SELECT TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins log own activity" ON public.admin_activity FOR INSERT TO authenticated
WITH CHECK (admin_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin')));

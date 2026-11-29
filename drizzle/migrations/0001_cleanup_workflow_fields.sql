ALTER TABLE public.profiles ADD COLUMN home_lat double precision CHECK (home_lat BETWEEN -90 AND 90), ADD COLUMN home_lng double precision CHECK (home_lng BETWEEN -180 AND 180), ADD COLUMN volunteer_requested_at timestamptz;
ALTER TABLE public.reports ADD COLUMN captured_at timestamptz;
ALTER TABLE public.cleanup_verifications ADD COLUMN latitude double precision, ADD COLUMN longitude double precision, ADD COLUMN distance_m double precision, ADD COLUMN waste_kg numeric(7,2) CHECK (waste_kg >= 0 AND waste_kg <= 5000), ADD COLUMN captured_at timestamptz;
CREATE UNIQUE INDEX volunteer_tasks_one_active_per_report ON public.volunteer_tasks (report_id) WHERE status IN ('open','in_progress');
CREATE INDEX profiles_home_idx ON public.profiles (home_lat, home_lng);
ALTER TABLE public.reports ADD COLUMN image_sha256 text;
ALTER TABLE public.cleanup_verifications ADD COLUMN gps_accuracy_m double precision, ADD COLUMN image_sha256 text;
REVOKE INSERT ON public.reports, public.cleanup_verifications FROM authenticated;
GRANT UPDATE (home_lat, home_lng, volunteer_requested_at) ON public.profiles TO authenticated;
CREATE POLICY "Read authorized spot photos" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'spot-photos' AND ((SELECT public.has_role((SELECT auth.uid()), 'admin')) OR EXISTS(SELECT 1 FROM public.reports r WHERE r.image_url = name) OR EXISTS(SELECT 1 FROM public.cleanup_verifications v WHERE v.after_image_url = name)));

CREATE FUNCTION public.get_spotless_overview() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT jsonb_build_object(
 'pins', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'title',category || ' cleanup','category',category,'status',status,'lat',round(latitude::numeric,3),'lng',round(longitude::numeric,3),'created_at',created_at)) FROM (SELECT * FROM public.reports WHERE status != 'rejected' ORDER BY created_at DESC LIMIT 300) r),'[]'::jsonb),
 'stats', jsonb_build_object('reports',(SELECT count(*) FROM public.reports WHERE status != 'rejected'),'cleaned',(SELECT count(*) FROM public.reports WHERE status='cleaned'),'volunteers',(SELECT count(*) FROM public.user_roles WHERE role='volunteer'),'participants',(SELECT count(DISTINCT submitted_by) FROM public.cleanup_verifications WHERE status='approved'),'wasteKg',(SELECT COALESCE(sum(waste_kg),0) FROM public.cleanup_verifications WHERE status='approved')),
 'wasteByType',COALESCE((SELECT jsonb_agg(jsonb_build_object('category',category,'kg',kg)) FROM (SELECT r.category,sum(v.waste_kg) AS kg FROM public.cleanup_verifications v JOIN public.volunteer_tasks t ON t.id=v.task_id JOIN public.reports r ON r.id=t.report_id WHERE v.status='approved' GROUP BY r.category) w),'[]'::jsonb),
 'leaders',COALESCE((SELECT jsonb_agg(jsonb_build_object('name','Volunteer '||left(user_id::text,6),'points',points)) FROM (SELECT user_id,sum(amount) AS points FROM public.civic_credits WHERE source_type='cleanup' AND created_at >= date_trunc('month',now()) GROUP BY user_id ORDER BY points DESC,user_id LIMIT 10) l),'[]'::jsonb),
 'allTimeLeaders',COALESCE((SELECT jsonb_agg(jsonb_build_object('name','Volunteer '||left(user_id::text,6),'points',points)) FROM (SELECT user_id,sum(amount) AS points FROM public.civic_credits WHERE source_type='cleanup' GROUP BY user_id ORDER BY points DESC,user_id LIMIT 10) l),'[]'::jsonb)
); $$;
REVOKE ALL ON FUNCTION public.get_spotless_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_spotless_overview() TO anon,authenticated,service_role;

CREATE FUNCTION public.claim_spot(_report_id uuid, _volunteer_id uuid, _admin_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reports%ROWTYPE; tid uuid;
BEGIN
 IF NOT public.has_role(_volunteer_id,'volunteer') THEN RAISE EXCEPTION 'Volunteer role required'; END IF;
 IF _admin_id IS NOT NULL AND NOT public.has_role(_admin_id,'admin') THEN RAISE EXCEPTION 'Admin role required'; END IF;
 SELECT * INTO r FROM public.reports WHERE id=_report_id FOR UPDATE;
 IF NOT FOUND OR r.status NOT IN ('pending','verified') THEN RAISE EXCEPTION 'This spot is no longer open'; END IF;
 INSERT INTO public.volunteer_tasks(report_id,title,max_volunteers,created_by) VALUES(r.id,r.title,1,COALESCE(_admin_id,_volunteer_id)) RETURNING id INTO tid;
 INSERT INTO public.task_assignments(task_id,volunteer_id,status) VALUES(tid,_volunteer_id,CASE WHEN _admin_id IS NULL THEN 'accepted'::public.assignment_status ELSE 'assigned'::public.assignment_status END);
 UPDATE public.reports SET status='assigned' WHERE id=r.id;
 INSERT INTO public.notifications(user_id,title,body) VALUES(r.user_id,'Volunteer assigned','A volunteer is assigned to your report.');
 IF _admin_id IS NOT NULL THEN
  INSERT INTO public.notifications(user_id,title,body) VALUES(_volunteer_id,'New cleanup assignment','An admin assigned a cleanup task to you.');
  INSERT INTO public.admin_activity(admin_id,action,target_table,target_id) VALUES(_admin_id,'assign_cleanup','reports',r.id);
 END IF;
 RETURN tid;
END $$;
REVOKE ALL ON FUNCTION public.claim_spot(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_spot(uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.move_cleanup(_task_id uuid,_actor uuid,_action text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.volunteer_tasks%ROWTYPE; a public.task_assignments%ROWTYPE;
BEGIN
 IF NOT public.has_role(_actor,'volunteer') THEN RAISE EXCEPTION 'Volunteer role required'; END IF;
 SELECT * INTO t FROM public.volunteer_tasks WHERE id=_task_id FOR UPDATE;
 SELECT * INTO a FROM public.task_assignments WHERE task_id=_task_id AND volunteer_id=_actor;
 IF a.id IS NULL OR t.status NOT IN ('open','in_progress') THEN RAISE EXCEPTION 'Task unavailable or not assigned to you'; END IF;
 IF _action='accept' THEN
  IF a.status != 'assigned' THEN RAISE EXCEPTION 'Assignment already accepted'; END IF;
  UPDATE public.task_assignments SET status='accepted' WHERE id=a.id;
 ELSIF _action='start' THEN
  IF t.status!='open' OR a.status!='accepted' THEN RAISE EXCEPTION 'Accept the assignment before starting'; END IF;
  UPDATE public.volunteer_tasks SET status='in_progress' WHERE id=t.id;
  UPDATE public.reports SET status='in_progress' WHERE id=t.report_id;
 ELSIF _action='release' THEN
  IF EXISTS(SELECT 1 FROM public.cleanup_verifications WHERE task_id=t.id AND status IN ('pending','approved')) THEN RAISE EXCEPTION 'Cannot release a cleanup awaiting review'; END IF;
  UPDATE public.task_assignments SET status='declined' WHERE id=a.id;
  UPDATE public.volunteer_tasks SET status='cancelled' WHERE id=t.id;
  UPDATE public.reports SET status='pending' WHERE id=t.report_id;
 ELSE RAISE EXCEPTION 'Invalid action'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.move_cleanup(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.move_cleanup(uuid,uuid,text) TO service_role;

CREATE FUNCTION public.record_cleanup_proof(_task_id uuid,_actor uuid,_path text,_lat double precision,_lng double precision,_accuracy double precision,_distance double precision,_kg numeric,_capture timestamptz,_hash text,_notes text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.volunteer_tasks%ROWTYPE; vid uuid; aid uuid;
BEGIN
 SELECT * INTO t FROM public.volunteer_tasks WHERE id=_task_id FOR UPDATE;
 IF t.id IS NULL OR t.status!='in_progress' OR NOT public.has_role(_actor,'volunteer') OR NOT EXISTS(SELECT 1 FROM public.task_assignments WHERE task_id=t.id AND volunteer_id=_actor AND status='accepted') THEN RAISE EXCEPTION 'Active accepted task required'; END IF;
 IF _distance>150 OR _accuracy>500 OR _capture<now()-interval '10 minutes' OR _capture>now()+interval '2 minutes' OR _capture<t.created_at THEN RAISE EXCEPTION 'Photo location or time is invalid'; END IF;
 IF EXISTS(SELECT 1 FROM public.reports WHERE image_sha256=_hash) OR EXISTS(SELECT 1 FROM public.cleanup_verifications WHERE image_sha256=_hash AND status!='rejected') THEN RAISE EXCEPTION 'Photo has already been used'; END IF;
 IF EXISTS(SELECT 1 FROM public.cleanup_verifications WHERE task_id=t.id AND status IN ('pending','approved')) THEN RAISE EXCEPTION 'Proof already submitted'; END IF;
 DELETE FROM public.cleanup_verifications WHERE task_id=t.id AND submitted_by=_actor AND status='rejected';
 INSERT INTO public.cleanup_verifications(task_id,submitted_by,after_image_url,latitude,longitude,gps_accuracy_m,distance_m,waste_kg,captured_at,image_sha256,notes) VALUES(t.id,_actor,_path,_lat,_lng,_accuracy,_distance,_kg,_capture,_hash,_notes) RETURNING id INTO vid;
 FOR aid IN SELECT user_id FROM public.user_roles WHERE role='admin' LOOP
  INSERT INTO public.notifications(user_id,title,body) VALUES(aid,'Cleanup needs verification','A before-and-after proof is ready for review.');
 END LOOP;
 RETURN vid;
END $$;
REVOKE ALL ON FUNCTION public.record_cleanup_proof(uuid,uuid,text,double precision,double precision,double precision,double precision,numeric,timestamptz,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_cleanup_proof(uuid,uuid,text,double precision,double precision,double precision,double precision,numeric,timestamptz,text,text) TO service_role;

CREATE FUNCTION public.review_cleanup_atomic(_verification uuid,_admin uuid,_approve boolean,_credits integer DEFAULT 50) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.cleanup_verifications%ROWTYPE; t public.volunteer_tasks%ROWTYPE; r public.reports%ROWTYPE; n integer;
BEGIN
 IF NOT public.has_role(_admin,'admin') THEN RAISE EXCEPTION 'Admin role required'; END IF;
 SELECT * INTO v FROM public.cleanup_verifications WHERE id=_verification FOR UPDATE;
 IF v.id IS NULL THEN RAISE EXCEPTION 'Verification not found'; END IF;
 IF v.status!='pending' THEN RETURN false; END IF;
 SELECT * INTO t FROM public.volunteer_tasks WHERE id=v.task_id FOR UPDATE;
 SELECT * INTO r FROM public.reports WHERE id=t.report_id FOR UPDATE;
 IF NOT _approve THEN
  UPDATE public.cleanup_verifications SET status='rejected',reviewed_by=_admin,reviewed_at=now() WHERE id=v.id;
  INSERT INTO public.notifications(user_id,title,body) VALUES(v.submitted_by,'Cleanup needs another photo','An admin rejected your proof. Review the spot and submit a new photo.');
 ELSE
  IF t.status!='in_progress' THEN RAISE EXCEPTION 'Task is not in progress'; END IF;
  IF _credits<1 OR _credits>10000 THEN RAISE EXCEPTION 'Invalid reward'; END IF;
  UPDATE public.cleanup_verifications SET status='approved',reviewed_by=_admin,reviewed_at=now() WHERE id=v.id;
  UPDATE public.task_assignments SET status='completed' WHERE task_id=t.id AND volunteer_id=v.submitted_by;
  UPDATE public.volunteer_tasks SET status='completed' WHERE id=t.id;
  UPDATE public.reports SET status='cleaned' WHERE id=r.id;
  INSERT INTO public.civic_credits(user_id,amount,reason,source_type,source_id) VALUES(v.submitted_by,_credits,'Verified cleanup: '||r.title,'cleanup',v.id) ON CONFLICT(user_id,source_type,source_id) DO NOTHING;
  SELECT count(*) INTO n FROM public.cleanup_verifications WHERE submitted_by=v.submitted_by AND status='approved';
  IF n>=1 THEN INSERT INTO public.achievements(user_id,code,title,description) VALUES(v.submitted_by,'eco_starter','Eco Starter','First verified cleanup') ON CONFLICT(user_id,code) DO NOTHING; END IF;
  IF n>=5 THEN INSERT INTO public.achievements(user_id,code,title,description) VALUES(v.submitted_by,'cleanup_hero','Cleanup Hero','5 verified cleanups') ON CONFLICT(user_id,code) DO NOTHING; END IF;
  IF n>=20 THEN INSERT INTO public.achievements(user_id,code,title,description) VALUES(v.submitted_by,'community_champion','Community Champion','20 verified cleanups') ON CONFLICT(user_id,code) DO NOTHING; END IF;
  INSERT INTO public.notifications(user_id,title,body) VALUES(v.submitted_by,'Cleanup verified', '+'||_credits||' Civic Credits earned for your verified cleanup.'),(r.user_id,'Your spot is SpotLess','Your report has been cleaned and verified.');
 END IF;
 INSERT INTO public.admin_activity(admin_id,action,target_table,target_id) VALUES(_admin,CASE WHEN _approve THEN 'approve_cleanup' ELSE 'reject_cleanup' END,'cleanup_verifications',v.id);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.review_cleanup_atomic(uuid,uuid,boolean,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_cleanup_atomic(uuid,uuid,boolean,integer) TO service_role;
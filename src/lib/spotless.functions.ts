import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { cleanupCheck, distanceMeters, NEARBY_RADIUS_M, photoTimeOk, statusColor, CREDITS_CLEANUP, CREDITS_REPORT_CLEANED } from "./geo";

const CATEGORIES = ["Mixed waste", "Plastic", "Paper", "Organic waste", "Other"] as const;
const coords = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) };
const overviewSchema = z.object({
  pins: z.array(z.object({ id: z.string(), title: z.string(), category: z.string(), status: z.string(), lat: z.number(), lng: z.number(), created_at: z.string() })),
  stats: z.object({ reports: z.number(), cleaned: z.number(), volunteers: z.number(), participants: z.number(), wasteKg: z.number() }),
  wasteByType: z.array(z.object({ category: z.string(), kg: z.number() })),
  leaders: z.array(z.object({ name: z.string(), points: z.number() })),
  allTimeLeaders: z.array(z.object({ name: z.string(), points: z.number() })),
});

// Public RPC exposes only a deliberately anonymized, rounded projection.
export const getOverview = createServerFn({ method: "GET" }).handler(async () => {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.rpc("get_spotless_overview");
  if (error) throw new Error("Could not load community statistics.");
  const overview = overviewSchema.parse(data);
  return { ...overview, pins: overview.pins.map((p) => ({ ...p, color: statusColor(p.status) })) };
});

const reportInput = z.object({ title: z.string().trim().min(3).max(120), category: z.enum(CATEGORIES), description: z.string().max(2000).optional(), ...coords, accuracy: z.number().min(0).max(5000), capturedAt: z.number(), photo: z.string().max(6_500_000) });
export const submitReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => reportInput.parse(d))
  .handler(async ({ data, context }) => {
    const { db, decodeJpeg, uploadPhoto, sha256, notifyNearbyVolunteers, adminIds, notify } = await import("./spotless.server");
    if (!photoTimeOk(data.capturedAt, Date.now())) throw new Error("Photo is too old. Please take a fresh photo.");
    if (data.accuracy > 500) throw new Error("GPS is not precise enough. Move to open sky and try again.");
    const bytes = decodeJpeg(data.photo);
    const hash = await sha256(bytes);
    const path = await uploadPhoto(context.userId, bytes);
    const { data: row, error } = await db.from("reports").insert({
      user_id: context.userId, title: data.title, category: data.category, description: data.description ?? null,
      latitude: data.lat, longitude: data.lng, image_url: path, image_sha256: hash, captured_at: new Date(data.capturedAt).toISOString(),
    }).select("id").single();
    if (error || !row) { await db.storage.from("spot-photos").remove([path]); throw new Error("Could not save the report."); }
    await notifyNearbyVolunteers(data.lat, data.lng, data.title, context.userId);
    await notify(await adminIds(), "New report", `"${data.title}" needs attention.`);
    return { id: row.id };
  });

export const getDashboard = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ lat: z.number().optional(), lng: z.number().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = context.userId;
    const { data: roleRows, error: roleError } = await context.supabase.from("user_roles").select("role").eq("user_id", uid);
    if (roleError) throw new Error("Could not read your permissions.");
    const roles = (roleRows ?? []).map((r) => r.role);
    const { db: privilegedDb, signedUrl } = await import("./spotless.server");
    const db = context.supabase;
    const isVol = roles.includes("volunteer") || roles.includes("admin");
    const isAdmin = roles.includes("admin");
    const [{ data: profile }, { data: myReports }, { data: notes }, { data: credits }, { data: badges }] = await Promise.all([
      db.from("profiles").select("display_name, city, total_credits, home_lat, home_lng, volunteer_requested_at").eq("id", uid).single(),
      db.from("reports").select("id, title, category, status, created_at").eq("user_id", uid).order("created_at", { ascending: false }).limit(50),
      db.from("notifications").select("id, title, body, read_at, created_at").eq("user_id", uid).order("created_at", { ascending: false }).limit(30),
      db.from("civic_credits").select("id, amount, reason, created_at").eq("user_id", uid).order("created_at", { ascending: false }).limit(30),
      db.from("achievements").select("code, title, description, awarded_at").eq("user_id", uid),
    ]);
    let nearby: { id: string; title: string; category: string; distance: number }[] = [];
    let tasks: { taskId: string; reportId: string; title: string; taskStatus: string; assignment: string; lat: number; lng: number; before: string | null; verification: string | null }[] = [];
    if (isVol) {
      const lat = data.lat ?? profile?.home_lat ?? null, lng = data.lng ?? profile?.home_lng ?? null;
      if (lat != null && lng != null) {
        const { data: open } = await privilegedDb.from("reports").select("id, title, category, latitude, longitude").in("status", ["pending", "verified"])
          .gte("latitude", lat - 0.03).lte("latitude", lat + 0.03).gte("longitude", lng - 0.045).lte("longitude", lng + 0.045).limit(200);
        nearby = (open ?? []).map((r) => ({ id: r.id, title: `${r.category} cleanup`, category: r.category, distance: Math.round(distanceMeters(lat, lng, r.latitude, r.longitude)) }))
          .filter((r) => r.distance <= NEARBY_RADIUS_M).sort((a, b) => a.distance - b.distance);
      }
      const { data: asg } = await db.from("task_assignments").select("status, task_id, volunteer_tasks(id, status, report_id, reports(id, title, latitude, longitude, image_url))").eq("volunteer_id", uid).order("assigned_at", { ascending: false }).limit(30);
      const { data: vers } = await db.from("cleanup_verifications").select("task_id, status").eq("submitted_by", uid);
      tasks = await Promise.all((asg ?? []).flatMap((a) => {
        const t = a.volunteer_tasks; const r = t?.reports;
        if (!t || !r) return [];
        return [signedUrl(r.image_url).then((before) => ({ taskId: t.id, reportId: r.id, title: r.title, taskStatus: t.status, assignment: a.status, lat: r.latitude, lng: r.longitude, before, verification: vers?.find((v) => v.task_id === t.id)?.status ?? null }))];
      }));
    }
    let admin = null as null | {
      pending: { id: string; title: string; volunteer: string; distance: number | null; wasteKg: number | null; notes: string | null; before: string | null; after: string | null; created_at: string }[];
      requests: { id: string; name: string; city: string | null; at: string }[];
      reports: { id: string; title: string; status: string; reporter: string; created_at: string }[];
      volunteers: { id: string; name: string; credits: number }[];
    };
    if (isAdmin) {
      const [{ data: pv }, { data: req }, { data: reps }, { data: volRoles }] = await Promise.all([
        db.from("cleanup_verifications").select("id, after_image_url, distance_m, waste_kg, notes, created_at, submitted_by, profiles!cleanup_verifications_submitted_by_fkey(display_name), volunteer_tasks(reports(title, image_url))").eq("status", "pending").order("created_at").limit(30),
        db.from("profiles").select("id, display_name, city, volunteer_requested_at").not("volunteer_requested_at", "is", null).limit(50),
        db.from("reports").select("id, title, status, created_at, profiles(display_name)").order("created_at", { ascending: false }).limit(50),
        db.from("user_roles").select("user_id").eq("role", "volunteer"),
      ]);
      const volIds = (volRoles ?? []).map((v) => v.user_id);
      const { data: vprofs } = volIds.length ? await db.from("profiles").select("id, display_name, total_credits").in("id", volIds) : { data: [] };
      admin = {
        pending: await Promise.all((pv ?? []).map(async (v) => ({ id: v.id, title: v.volunteer_tasks?.reports?.title ?? "Spot", volunteer: v.profiles?.display_name ?? "Volunteer", distance: v.distance_m, wasteKg: v.waste_kg, notes: v.notes, before: await signedUrl(v.volunteer_tasks?.reports?.image_url ?? null), after: await signedUrl(v.after_image_url), created_at: v.created_at }))),
        requests: (req ?? []).filter((p) => !volIds.includes(p.id)).map((p) => ({ id: p.id, name: p.display_name ?? "User", city: p.city, at: p.volunteer_requested_at ?? p.id })),
        reports: (reps ?? []).map((r) => ({ id: r.id, title: r.title, status: r.status, reporter: r.profiles?.display_name ?? "User", created_at: r.created_at })),
        volunteers: (vprofs ?? []).map((p) => ({ id: p.id, name: p.display_name ?? "Volunteer", credits: p.total_credits })).sort((a, b) => b.credits - a.credits),
      };
    }
    return { roles, profile, myReports: myReports ?? [], notes: notes ?? [], credits: credits ?? [], badges: badges ?? [], nearby, tasks, admin };
  });

export const updateProfile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ display_name: z.string().trim().min(1).max(80), city: z.string().trim().max(80), home: z.object(coords).nullable().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const patch: { display_name: string; city: string; home_lat?: number; home_lng?: number } = { display_name: data.display_name, city: data.city };
    if (data.home) { patch.home_lat = data.home.lat; patch.home_lng = data.home.lng; }
    const { error } = await db.from("profiles").update(patch).eq("id", context.userId);
    if (error) throw new Error("Could not save your profile.");
    return { ok: true };
  });

export const requestVolunteer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { notify, adminIds } = await import("./spotless.server");
    await context.supabase.from("profiles").update({ volunteer_requested_at: new Date().toISOString() }).eq("id", context.userId);
    await notify(await adminIds(), "Volunteer request", "A user asked to become a volunteer.");
    return { ok: true };
  });

export const markNotesRead = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await context.supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", context.userId).is("read_at", null);
    return { ok: true };
  });

// Only the caller's authenticated role rows authorize privileged actions.
async function checkRole(client: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>, uid: string, role: "volunteer" | "admin") {
  const { data, error } = await client.rpc("has_role", { _user_id: uid, _role: role });
  if (error || !data) throw new Error(`Only ${role}s can do this.`);
}

export const acceptReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ reportId: z.string().uuid(), ...coords }).parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "volunteer");
    const { db } = await import("./spotless.server");
    const { data: rep } = await db.from("reports").select("id, latitude, longitude").eq("id", data.reportId).single();
    if (!rep || distanceMeters(data.lat, data.lng, rep.latitude, rep.longitude) > NEARBY_RADIUS_M) throw new Error("Choose an open spot within 3 km of your location.");
    const { data: taskId, error } = await db.rpc("claim_spot", { _report_id: rep.id, _volunteer_id: context.userId });
    if (error || !taskId) throw new Error("This spot has already been claimed or is no longer open.");
    return { taskId };
  });

export const assignReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ reportId: z.string().uuid(), volunteerId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "admin");
    const { db } = await import("./spotless.server");
    const { data: taskId, error } = await db.rpc("claim_spot", { _report_id: data.reportId, _volunteer_id: data.volunteerId, _admin_id: context.userId });
    if (error || !taskId) throw new Error("Choose an approved volunteer and an unclaimed report.");
    return { taskId };
  });

const taskInput = z.object({ taskId: z.string().uuid() });
export const acceptAssignment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => taskInput.parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "volunteer");
    const { db } = await import("./spotless.server");
    const { error } = await db.rpc("move_cleanup", { _task_id: data.taskId, _actor: context.userId, _action: "accept" });
    if (error) throw new Error("Assignment unavailable.");
    return { ok: true };
  });
export const startCleanup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => taskInput.parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "volunteer");
    const { db } = await import("./spotless.server");
    const { error } = await db.rpc("move_cleanup", { _task_id: data.taskId, _actor: context.userId, _action: "start" });
    if (error) throw new Error("Accept the assignment before starting; task must still be open.");
    return { ok: true };
  });
export const cancelTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => taskInput.parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "volunteer");
    const { db } = await import("./spotless.server");
    const { error } = await db.rpc("move_cleanup", { _task_id: data.taskId, _actor: context.userId, _action: "release" });
    if (error) throw new Error("This task cannot be released while awaiting review or after completion.");
    return { ok: true };
  });

const cleanupInput = z.object({ taskId: z.string().uuid(), ...coords, accuracy: z.number().min(0).max(500), capturedAt: z.number(), wasteKg: z.number().min(0).max(5000), notes: z.string().max(1000).optional(), photo: z.string().max(6_500_000) });
export const submitCleanup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => cleanupInput.parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "volunteer");
    const { data: assignment } = await context.supabase.from("task_assignments").select("volunteer_tasks(id,status,created_at,reports(latitude,longitude,image_sha256))").eq("task_id",data.taskId).eq("volunteer_id",context.userId).single();
    const task=assignment?.volunteer_tasks, report=task?.reports;
    if (!task || !report || task.status !== "in_progress") throw new Error("Start your assigned cleanup first.");
    if (!photoTimeOk(data.capturedAt, Date.now(), new Date(task.created_at).getTime())) throw new Error("Photo is too old. Take a fresh photo now.");
    const distance = Math.round(distanceMeters(report.latitude, report.longitude, data.lat, data.lng));
    if (cleanupCheck(distance, data.accuracy) === "reject") throw new Error(`You are ${distance} m from the spot. Return to the spot before submitting.`);
    const { db, decodeJpeg, uploadPhoto, sha256 } = await import("./spotless.server");
    const bytes=decodeJpeg(data.photo), hash=await sha256(bytes);
    if (hash===report.image_sha256) throw new Error("The before and after photo cannot be identical.");
    const path=await uploadPhoto(context.userId,bytes);
    const { data: id, error } = await db.rpc("record_cleanup_proof",{ _task_id: task.id, _actor: context.userId, _path: path, _lat:data.lat,_lng:data.lng,_accuracy:data.accuracy,_distance:distance,_kg:data.wasteKg,_capture:new Date(data.capturedAt).toISOString(),_hash:hash,_notes:data.notes ?? "" });
    if (error || !id) { await db.storage.from("spot-photos").remove([path]); throw new Error("Proof already submitted, photo already used, or task unavailable."); }
    // GPS confirms proximity, not cleanliness: every proof requires human review.
    return { verified: false };
  });

export const reviewCleanup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), approve: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "admin");
    const { db, notify } = await import("./spotless.server");
    const { data: changed, error } = await db.rpc("review_cleanup_atomic",{_verification:data.id,_admin:context.userId,_approve:data.approve,_credits:CREDITS_CLEANUP});
    if (error) throw new Error("Could not review this cleanup.");
    if (data.approve) {
      // Reporter reward (10 credits). The approval above stays atomic and untouched; this runs
      // after it. civic_credits has UNIQUE (user_id, source_type, source_id), so repeating this
      // can never pay twice. Leaderboards only count source_type = 'cleanup', so they are unaffected.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { data: ver, error: verErr } = await db.from("cleanup_verifications").select("status, submitted_by, task_id").eq("id", data.id).single();
          if (verErr || !ver) throw verErr ?? new Error("verification not found");
          if (ver.status !== "approved") break;
          const { data: task, error: taskErr } = await db.from("volunteer_tasks").select("report_id").eq("id", ver.task_id).single();
          if (taskErr || !task) throw taskErr ?? new Error("task not found");
          const { data: rep, error: repErr } = await db.from("reports").select("id, user_id, title").eq("id", task.report_id).single();
          if (repErr || !rep) throw repErr ?? new Error("report not found");
          if (rep.user_id === ver.submitted_by) break; // same person: no reporter reward
          const { data: inserted, error: creditErr } = await db.from("civic_credits").upsert(
            { user_id: rep.user_id, amount: CREDITS_REPORT_CLEANED, reason: `Your report was cleaned: ${rep.title}`, source_type: "report_cleaned", source_id: rep.id },
            { onConflict: "user_id,source_type,source_id", ignoreDuplicates: true },
          ).select("id");
          if (creditErr) throw creditErr;
          if (inserted?.length) await notify([rep.user_id], "Civic Credits earned", `+${CREDITS_REPORT_CLEANED} Civic Credits because your report was cleaned.`);
          break;
        } catch (e) {
          console.error(`Reporter reward attempt ${attempt + 1} failed`, e);
        }
      }
    }
    return { ok: !!changed };
  });

export const setVolunteer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid(), grant: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "admin");
    const { db, notify } = await import("./spotless.server");
    if (data.grant) {
      const { error } = await db.from("user_roles").upsert({ user_id: data.userId, role: "volunteer" }, { onConflict: "user_id,role", ignoreDuplicates: true });
      if (error) throw new Error("Could not approve this volunteer.");
      await notify([data.userId], "You're a volunteer now!", "Open your dashboard to find nearby spots.");
    } else {
      const { count } = await db.from("task_assignments").select("id",{count:"exact",head:true}).eq("volunteer_id",data.userId).in("status",["accepted","assigned"]);
      if (count) throw new Error("Reassign or release this volunteer's active tasks first.");
      const { error } = await db.from("user_roles").delete().eq("user_id", data.userId).eq("role", "volunteer");
      if (error) throw new Error("Could not remove this volunteer.");
    }
    await db.from("profiles").update({ volunteer_requested_at: null }).eq("id", data.userId);
    await db.from("admin_activity").insert({ admin_id: context.userId, action: data.grant ? "grant_volunteer" : "revoke_volunteer", target_table: "user_roles", target_id: data.userId });
    return { ok: true };
  });

export const rejectReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ reportId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await checkRole(context.supabase, context.userId, "admin");
    const { error } = await context.supabase.from("reports").update({ status: "rejected" }).eq("id", data.reportId).in("status", ["pending", "verified"]);
    if (error) throw new Error("Could not close this report.");
    await context.supabase.from("admin_activity").insert({ admin_id: context.userId, action: "reject_report", target_table: "reports", target_id: data.reportId });
    return { ok: true };
  });

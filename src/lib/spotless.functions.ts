import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { cleanupCheck, distanceMeters, NEARBY_RADIUS_M, photoTimeOk, roundCoord, statusColor, CO2E_PER_KG } from "./geo";

const CATEGORIES = ["Mixed waste", "Plastic", "Paper", "Organic waste", "Other"] as const;
const coords = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) };
const s = () => import("./spotless.server");
const nameOf = (n: string | null | undefined) => {
  const parts = (n ?? "Volunteer").trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]}.` : parts[0] || "Volunteer";
};

// Public: map pins (rounded location, no personal data), stats and leaderboard.
export const getOverview = createServerFn({ method: "GET" }).handler(async () => {
  const { db } = await s();
  const [{ data: reports }, { count: total }, { count: cleaned }, { count: volunteers }, { data: waste }] = await Promise.all([
    db.from("reports").select("id, title, category, status, latitude, longitude, created_at").neq("status", "rejected").order("created_at", { ascending: false }).limit(300),
    db.from("reports").select("id", { count: "exact", head: true }).neq("status", "rejected"),
    db.from("reports").select("id", { count: "exact", head: true }).eq("status", "cleaned"),
    db.from("user_roles").select("id", { count: "exact", head: true }).eq("role", "volunteer"),
    db.from("cleanup_verifications").select("waste_kg").eq("status", "approved"),
  ]);
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const { data: credits } = await db.from("civic_credits").select("user_id, amount").gte("created_at", monthStart.toISOString()).eq("source_type", "cleanup");
  const sums = new Map<string, number>();
  for (const c of credits ?? []) sums.set(c.user_id, (sums.get(c.user_id) ?? 0) + c.amount);
  const top = [...sums.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const { data: profs } = top.length ? await db.from("profiles").select("id, display_name").in("id", top.map((t) => t[0])) : { data: [] };
  const wasteKg = (waste ?? []).reduce((a, w) => a + Number(w.waste_kg ?? 0), 0);
  return {
    pins: (reports ?? []).map((r) => ({ id: r.id, title: r.title, category: r.category, status: r.status, color: statusColor(r.status), lat: roundCoord(r.latitude), lng: roundCoord(r.longitude), created_at: r.created_at })),
    stats: { reports: total ?? 0, cleaned: cleaned ?? 0, volunteers: volunteers ?? 0, wasteKg: Math.round(wasteKg * 10) / 10, co2eKg: Math.round(wasteKg * CO2E_PER_KG) },
    leaders: top.map(([id, points]) => ({ name: nameOf(profs?.find((p) => p.id === id)?.display_name), points })),
  };
});

const reportInput = z.object({ title: z.string().trim().min(3).max(120), category: z.enum(CATEGORIES), description: z.string().max(2000).optional(), ...coords, accuracy: z.number().min(0).max(5000), capturedAt: z.number(), photo: z.string().max(6_500_000) });
export const submitReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => reportInput.parse(d))
  .handler(async ({ data, context }) => {
    const { db, decodeJpeg, uploadPhoto, notifyNearbyVolunteers, adminIds, notify } = await s();
    if (!photoTimeOk(data.capturedAt, Date.now())) throw new Error("Photo is too old. Please take a fresh photo.");
    if (data.accuracy > 500) throw new Error("GPS is not precise enough. Move to open sky and try again.");
    const path = await uploadPhoto(context.userId, decodeJpeg(data.photo));
    const { data: row, error } = await db.from("reports").insert({
      user_id: context.userId, title: data.title, category: data.category, description: data.description ?? null,
      latitude: data.lat, longitude: data.lng, image_url: path, captured_at: new Date(data.capturedAt).toISOString(),
    }).select("id").single();
    if (error || !row) throw new Error("Could not save the report.");
    await notifyNearbyVolunteers(data.lat, data.lng, data.title, context.userId);
    await notify(await adminIds(), "New report", `"${data.title}" needs attention.`);
    return { id: row.id };
  });

export const getDashboard = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ lat: z.number().optional(), lng: z.number().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, getRoles, signedUrl } = await s();
    const uid = context.userId;
    const roles = await getRoles(uid);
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
        const { data: open } = await db.from("reports").select("id, title, category, latitude, longitude").in("status", ["pending", "verified"])
          .gte("latitude", lat - 0.03).lte("latitude", lat + 0.03).gte("longitude", lng - 0.045).lte("longitude", lng + 0.045).limit(200);
        nearby = (open ?? []).map((r) => ({ id: r.id, title: r.title, category: r.category, distance: Math.round(distanceMeters(lat, lng, r.latitude, r.longitude)) }))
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
        requests: (req ?? []).filter((p) => !volIds.includes(p.id)).map((p) => ({ id: p.id, name: p.display_name ?? "User", city: p.city, at: p.volunteer_requested_at! })),
        reports: (reps ?? []).map((r) => ({ id: r.id, title: r.title, status: r.status, reporter: r.profiles?.display_name ?? "User", created_at: r.created_at })),
        volunteers: (vprofs ?? []).map((p) => ({ id: p.id, name: p.display_name ?? "Volunteer", credits: p.total_credits })).sort((a, b) => b.credits - a.credits),
      };
    }
    return { roles, profile, myReports: myReports ?? [], notes: notes ?? [], credits: credits ?? [], badges: badges ?? [], nearby, tasks, admin };
  });

export const updateProfile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ display_name: z.string().trim().min(1).max(80), city: z.string().trim().max(80), home: z.object(coords).nullable().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await s();
    const patch: { display_name: string; city: string; home_lat?: number; home_lng?: number } = { display_name: data.display_name, city: data.city };
    if (data.home) { patch.home_lat = data.home.lat; patch.home_lng = data.home.lng; }
    await db.from("profiles").update(patch).eq("id", context.userId);
    return { ok: true };
  });

export const requestVolunteer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, notify, adminIds } = await s();
    await db.from("profiles").update({ volunteer_requested_at: new Date().toISOString() }).eq("id", context.userId);
    await notify(await adminIds(), "Volunteer request", "A user asked to become a volunteer.");
    return { ok: true };
  });

export const markNotesRead = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db } = await s();
    await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", context.userId).is("read_at", null);
    return { ok: true };
  });

// Volunteer claims a spot. A unique index allows one active task per report.
export const acceptReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ reportId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, requireRole, notify } = await s();
    await requireRole(context.userId, "volunteer");
    const { data: rep } = await db.from("reports").select("id, title, user_id, status").eq("id", data.reportId).single();
    if (!rep || !["pending", "verified"].includes(rep.status)) throw new Error("This spot is no longer open.");
    const { data: task, error } = await db.from("volunteer_tasks").insert({ report_id: rep.id, title: rep.title, max_volunteers: 1, created_by: context.userId }).select("id").single();
    if (error || !task) throw new Error("Another volunteer already claimed this spot.");
    await db.from("task_assignments").insert({ task_id: task.id, volunteer_id: context.userId, status: "accepted" });
    await db.from("reports").update({ status: "assigned" }).eq("id", rep.id);
    await notify([rep.user_id], "A volunteer is on it", `Your report "${rep.title}" was accepted by a volunteer.`);
    return { taskId: task.id };
  });

async function ownTask(taskId: string, uid: string) {
  const { db } = await s();
  const { data: a } = await db.from("task_assignments").select("status, volunteer_tasks(id, status, created_at, report_id, reports(id, latitude, longitude, image_url, title, user_id))").eq("task_id", taskId).eq("volunteer_id", uid).single();
  const t = a?.volunteer_tasks; const r = t?.reports;
  if (!a || !t || !r) throw new Error("This task is not assigned to you.");
  return { a, t, r };
}

export const startCleanup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ taskId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, notify } = await s();
    const { t, r } = await ownTask(data.taskId, context.userId);
    if (t.status !== "open") throw new Error("Cleanup already started.");
    await db.from("volunteer_tasks").update({ status: "in_progress" }).eq("id", t.id);
    await db.from("reports").update({ status: "in_progress" }).eq("id", r.id);
    await notify([r.user_id], "Cleanup in progress", `A volunteer started cleaning "${r.title}".`);
    return { ok: true };
  });

export const cancelTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ taskId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await s();
    const { t, r } = await ownTask(data.taskId, context.userId);
    if (t.status === "completed") throw new Error("Task is already completed.");
    await db.from("task_assignments").update({ status: "declined" }).eq("task_id", t.id).eq("volunteer_id", context.userId);
    await db.from("volunteer_tasks").update({ status: "cancelled" }).eq("id", t.id);
    await db.from("reports").update({ status: "pending" }).eq("id", r.id);
    return { ok: true };
  });

const cleanupInput = z.object({ taskId: z.string().uuid(), ...coords, accuracy: z.number().min(0).max(5000), capturedAt: z.number(), wasteKg: z.number().min(0).max(5000), notes: z.string().max(1000).optional(), photo: z.string().max(6_500_000) });
export const submitCleanup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => cleanupInput.parse(d))
  .handler(async ({ data, context }) => {
    const { db, decodeJpeg, uploadPhoto, sha256, BUCKET, approveVerification, notify, adminIds } = await s();
    const { t, r } = await ownTask(data.taskId, context.userId);
    if (t.status !== "in_progress") throw new Error("Start the cleanup before submitting the after photo.");
    if (!photoTimeOk(data.capturedAt, Date.now(), new Date(t.created_at).getTime())) throw new Error("Photo time is not valid. Take a fresh photo now.");
    const distance = Math.round(distanceMeters(r.latitude, r.longitude, data.lat, data.lng));
    const check = cleanupCheck(distance, data.accuracy);
    if (check === "reject") throw new Error(`You are ${distance} m from the spot. Go to the spot (within 150 m) and try again.`);
    const bytes = decodeJpeg(data.photo);
    if (r.image_url) {
      const { data: before } = await db.storage.from(BUCKET).download(r.image_url);
      if (before && (await sha256(new Uint8Array(await before.arrayBuffer()))) === (await sha256(bytes))) throw new Error("The after photo is identical to the before photo.");
    }
    const path = await uploadPhoto(context.userId, bytes);
    await db.from("cleanup_verifications").delete().eq("task_id", t.id).eq("submitted_by", context.userId).eq("status", "rejected");
    const { data: v, error } = await db.from("cleanup_verifications").insert({
      task_id: t.id, submitted_by: context.userId, after_image_url: path, notes: data.notes ?? null, latitude: data.lat, longitude: data.lng,
      distance_m: distance, waste_kg: data.wasteKg, captured_at: new Date(data.capturedAt).toISOString(),
    }).select("id").single();
    if (error || !v) throw new Error("A cleanup proof was already submitted for this task.");
    if (check === "auto") { await approveVerification(v.id, null); return { verified: true }; }
    await notify(await adminIds(), "Cleanup needs review", `"${r.title}" after photo is waiting for verification.`);
    return { verified: false };
  });

export const reviewCleanup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), approve: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, requireRole, approveVerification, notify } = await s();
    await requireRole(context.userId, "admin");
    if (data.approve) await approveVerification(data.id, context.userId);
    else {
      const { data: v } = await db.from("cleanup_verifications").update({ status: "rejected", reviewed_by: context.userId, reviewed_at: new Date().toISOString() }).eq("id", data.id).eq("status", "pending").select("submitted_by").single();
      if (v) await notify([v.submitted_by], "Cleanup not verified", "Your after photo was not accepted. Please check the spot and submit again.");
    }
    await db.from("admin_activity").insert({ admin_id: context.userId, action: data.approve ? "approve_cleanup" : "reject_cleanup", target_table: "cleanup_verifications", target_id: data.id });
    return { ok: true };
  });

export const setVolunteer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid(), grant: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, requireRole, notify } = await s();
    await requireRole(context.userId, "admin");
    if (data.grant) {
      await db.from("user_roles").upsert({ user_id: data.userId, role: "volunteer" }, { onConflict: "user_id,role", ignoreDuplicates: true });
      await notify([data.userId], "You're a volunteer now!", "Open your dashboard to find spots near you.");
    } else await db.from("user_roles").delete().eq("user_id", data.userId).eq("role", "volunteer");
    await db.from("profiles").update({ volunteer_requested_at: null }).eq("id", data.userId);
    await db.from("admin_activity").insert({ admin_id: context.userId, action: data.grant ? "grant_volunteer" : "revoke_volunteer", target_table: "user_roles", target_id: data.userId });
    return { ok: true };
  });

export const rejectReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ reportId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, requireRole, notify } = await s();
    await requireRole(context.userId, "admin");
    const { data: r } = await db.from("reports").update({ status: "rejected" }).eq("id", data.reportId).in("status", ["pending", "verified"]).select("user_id, title").single();
    if (r) await notify([r.user_id], "Report closed", `"${r.title}" was reviewed and closed by an admin.`);
    await db.from("admin_activity").insert({ admin_id: context.userId, action: "reject_report", target_table: "reports", target_id: data.reportId });
    return { ok: !!r };
  });

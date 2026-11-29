import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { badgesFor, CREDITS_CLEANUP, CREDITS_REPORT_CLEANED, distanceMeters, NEARBY_RADIUS_M } from "./geo";

export const BUCKET = "spot-photos";
export const db = supabaseAdmin;

export async function getRoles(userId: string): Promise<string[]> {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId);
  return (data ?? []).map((r) => r.role);
}
export async function requireRole(userId: string, role: "volunteer" | "admin") {
  const roles = await getRoles(userId);
  if (!roles.includes(role) && !roles.includes("admin")) throw new Error(`Only ${role}s can do this.`);
  return roles;
}

export function decodeJpeg(dataUrl: string): Uint8Array<ArrayBuffer> {
  const prefix = "data:image/jpeg;base64,";
  if (!dataUrl.startsWith(prefix)) throw new Error("Photo must be a live camera JPEG.");
  const bin = atob(dataUrl.slice(prefix.length));
  if (bin.length < 5000 || bin.length > 4_500_000) throw new Error("Photo size is not valid.");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function uploadPhoto(userId: string, bytes: Uint8Array): Promise<string> {
  const path = `${userId}/${crypto.randomUUID()}.jpg`;
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "image/jpeg" });
  if (error) throw new Error("Could not save the photo.");
  return path;
}
export async function signedUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data } = await db.storage.from(BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

export async function notify(userIds: string[], title: string, body: string, link = "/dashboard") {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  await db.from("notifications").insert(ids.map((user_id) => ({ user_id, title, body, link })));
}
export async function adminIds(): Promise<string[]> {
  const { data } = await db.from("user_roles").select("user_id").eq("role", "admin");
  return (data ?? []).map((r) => r.user_id);
}

export async function notifyNearbyVolunteers(lat: number, lng: number, title: string, exclude: string) {
  const d = 0.03; // ~3 km box, refined below
  const { data: vols } = await db.from("user_roles").select("user_id").eq("role", "volunteer");
  const ids = (vols ?? []).map((v) => v.user_id).filter((id) => id !== exclude);
  if (!ids.length) return;
  const { data: profs } = await db.from("profiles").select("id, home_lat, home_lng").in("id", ids)
    .gte("home_lat", lat - d).lte("home_lat", lat + d).gte("home_lng", lng - d * 1.5).lte("home_lng", lng + d * 1.5);
  const near = (profs ?? []).filter((p) => p.home_lat != null && p.home_lng != null && distanceMeters(lat, lng, p.home_lat, p.home_lng) <= NEARBY_RADIUS_M);
  await notify(near.map((p) => p.id), "New spot near you", `"${title}" was reported within 3 km. Can you help?`);
}

// Marks a cleanup as verified: report cleaned, credits and badges awarded once.
export async function approveVerification(verificationId: string, reviewerId: string | null) {
  const { data: v } = await db.from("cleanup_verifications").select("id, task_id, submitted_by, status").eq("id", verificationId).single();
  if (!v) throw new Error("Verification not found.");
  if (v.status === "approved") return;
  const { data: task } = await db.from("volunteer_tasks").select("id, report_id").eq("id", v.task_id).single();
  if (!task) throw new Error("Task not found.");
  const { data: report } = await db.from("reports").select("id, user_id, title").eq("id", task.report_id).single();
  if (!report) throw new Error("Report not found.");
  const now = new Date().toISOString();
  await db.from("cleanup_verifications").update({ status: "approved", reviewed_by: reviewerId, reviewed_at: now }).eq("id", v.id);
  await db.from("volunteer_tasks").update({ status: "completed" }).eq("id", task.id);
  await db.from("task_assignments").update({ status: "completed" }).eq("task_id", task.id).eq("volunteer_id", v.submitted_by);
  await db.from("reports").update({ status: "cleaned" }).eq("id", report.id);
  await db.from("civic_credits").upsert([
    { user_id: v.submitted_by, amount: CREDITS_CLEANUP, reason: `Verified cleanup: ${report.title}`, source_type: "cleanup", source_id: v.id },
    { user_id: report.user_id, amount: CREDITS_REPORT_CLEANED, reason: `Your report was cleaned: ${report.title}`, source_type: "report_cleaned", source_id: report.id },
  ], { onConflict: "user_id,source_type,source_id", ignoreDuplicates: true });
  const { count } = await db.from("cleanup_verifications").select("id", { count: "exact", head: true }).eq("submitted_by", v.submitted_by).eq("status", "approved");
  const badges = badgesFor(count ?? 0).map((b) => ({ user_id: v.submitted_by, code: b.code, title: b.title, description: b.description }));
  if (badges.length) await db.from("achievements").upsert(badges, { onConflict: "user_id,code", ignoreDuplicates: true });
  await notify([v.submitted_by], "Cleanup verified 🎉", `+${CREDITS_CLEANUP} Civic Credits for "${report.title}".`);
  if (report.user_id !== v.submitted_by) await notify([report.user_id], "Your spot is SpotLess!", `"${report.title}" was cleaned and verified. +${CREDITS_REPORT_CLEANED} credits.`);
}

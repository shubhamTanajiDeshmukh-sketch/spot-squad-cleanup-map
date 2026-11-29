import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { distanceMeters, NEARBY_RADIUS_M } from "./geo";

export const BUCKET = "spot-photos";
export const db = supabaseAdmin;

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


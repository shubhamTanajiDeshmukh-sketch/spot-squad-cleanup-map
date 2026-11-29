// Pure SpotLess rules shared by server and client.
export const NEARBY_RADIUS_M = 3000;
export const CLEANUP_MAX_DISTANCE_M = 150;
export const AUTO_VERIFY_DISTANCE_M = 50;
export const AUTO_VERIFY_ACCURACY_M = 30;
export const PHOTO_MAX_AGE_MS = 10 * 60 * 1000;
export const CREDITS_CLEANUP = 50;
export const CREDITS_REPORT_CLEANED = 10;
// Estimated kg CO2e avoided per kg of waste properly disposed (assumption, shown to users).
export const CO2E_PER_KG = 0.5;

export function distanceMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export type MapColor = "red" | "orange" | "blue" | "green";
export function statusColor(status: string): MapColor | null {
  if (status === "pending" || status === "verified") return "red";
  if (status === "assigned") return "orange";
  if (status === "in_progress") return "blue";
  if (status === "cleaned") return "green";
  return null;
}
export function statusLabel(status: string): string {
  const c = statusColor(status);
  return c === "red" ? "Active" : c === "orange" ? "Assigned" : c === "blue" ? "In progress" : c === "green" ? "Cleared" : "Rejected";
}

// Public map shows coordinates rounded to ~110 m.
export function roundCoord(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function photoTimeOk(capturedAtMs: number, nowMs: number, notBeforeMs = 0): boolean {
  return capturedAtMs <= nowMs + 2 * 60 * 1000 && nowMs - capturedAtMs <= PHOTO_MAX_AGE_MS && capturedAtMs >= notBeforeMs;
}

export function cleanupCheck(distanceM: number, accuracyM: number): "reject" | "auto" | "review" {
  if (distanceM > CLEANUP_MAX_DISTANCE_M) return "reject";
  if (distanceM <= AUTO_VERIFY_DISTANCE_M && accuracyM <= AUTO_VERIFY_ACCURACY_M) return "auto";
  return "review";
}

export const VOLUNTEER_BADGES = [
  { min: 1, code: "eco_starter", title: "Eco Starter", description: "First verified cleanup" },
  { min: 5, code: "cleanup_hero", title: "Cleanup Hero", description: "5 verified cleanups" },
  { min: 20, code: "community_champion", title: "Community Champion", description: "20 verified cleanups" },
] as const;
export function badgesFor(verifiedCount: number) {
  return VOLUNTEER_BADGES.filter((b) => verifiedCount >= b.min);
}

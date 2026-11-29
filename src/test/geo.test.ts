import { describe, expect, it } from "vitest";
import { badgesFor, cleanupCheck, distanceMeters, photoTimeOk, statusColor } from "@/lib/geo";

describe("SpotLess rules", () => {
  it("measures ~1.11 km per 0.01° latitude", () => {
    expect(Math.round(distanceMeters(18.5, 73.8, 18.51, 73.8))).toBe(1112);
  });
  it("maps statuses to the four map colours", () => {
    expect(statusColor("pending")).toBe("red");
    expect(statusColor("assigned")).toBe("orange");
    expect(statusColor("in_progress")).toBe("blue");
    expect(statusColor("cleaned")).toBe("green");
    expect(statusColor("rejected")).toBeNull();
  });
  it("rejects after photos far from the spot, auto-verifies close precise ones", () => {
    expect(cleanupCheck(200, 5)).toBe("reject");
    expect(cleanupCheck(20, 10)).toBe("auto");
    expect(cleanupCheck(100, 10)).toBe("review");
    expect(cleanupCheck(20, 80)).toBe("review");
  });
  it("rejects stale or pre-task photos", () => {
    const now = 1_000_000_000;
    expect(photoTimeOk(now - 60_000, now)).toBe(true);
    expect(photoTimeOk(now - 11 * 60_000, now)).toBe(false);
    expect(photoTimeOk(now - 60_000, now, now)).toBe(false);
  });
  it("awards badges by verified cleanup count", () => {
    expect(badgesFor(0)).toHaveLength(0);
    expect(badgesFor(5).map((b) => b.code)).toEqual(["eco_starter", "cleanup_hero"]);
  });
});

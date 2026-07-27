import { describe, it, expect } from "vitest";
import { cardInteraction } from "@/lib/compute";

describe("cardInteraction", () => {
  it("computes kill math both ways and a duel verdict for two troops", () => {
    const r = cardInteraction("Prince", "Mini P.E.K.K.A.", 11) as any;
    expect(r.error).toBeUndefined();
    expect(r.matchup).toBe("Prince vs Mini P.E.K.K.A.");
    const a = r["Prince_attacking_Mini P.E.K.K.A."];
    expect(a.hitsToKill).toBeGreaterThan(0);
    expect(a.timeToKillSec).toBeGreaterThan(0);
    expect(typeof r.duel).toBe("string");
  });

  it("flags reach when a grounded attacker faces a flying unit", () => {
    // Mini P.E.K.K.A. is ground-only and cannot hit a Balloon (flying).
    const r = cardInteraction("Mini P.E.K.K.A.", "Balloon", 11) as any;
    const mpVsBalloon = r["Mini P.E.K.K.A._attacking_Balloon"];
    expect(mpVsBalloon.reaches).toBe(false);
    expect(r.duel).toMatch(/can't hit back|neither/i);
  });

  it("knows buildings-only attackers can't damage troops", () => {
    // Balloon targets buildings only — it cannot hit a Mini P.E.K.K.A., and vice-versa
    // (Mini P.E.K.K.A. is ground-only, Balloon flies), so neither can damage the other.
    const r = cardInteraction("Balloon", "Mini P.E.K.K.A.", 11) as any;
    expect(r["Balloon_attacking_Mini P.E.K.K.A."].reaches).toBe(false);
    expect(r.duel).toMatch(/neither/i);
    // But Balloon CAN hit a Cannon (a building).
    const r2 = cardInteraction("Balloon", "Cannon", 11) as any;
    expect(r2["Balloon_attacking_Cannon"].reaches).toBe(true);
  });

  it("handles a spell attacker with one-shot math, not a duel", () => {
    const r = cardInteraction("Fireball", "Musketeer", 11) as any;
    const fb = r["Fireball_attacking_Musketeer"];
    expect(typeof fb.oneShotKill).toBe("boolean");
    expect(r.duel).toMatch(/spell/i);
  });

  it("errors on unknown or identical cards", () => {
    expect((cardInteraction("Zzzq", "Knight") as any).error).toBeTruthy();
    expect((cardInteraction("Knight", "knight") as any).error).toBeTruthy();
  });

  it("reports range comparison when both ranges are known", () => {
    const r = cardInteraction("Musketeer", "Knight", 11) as any;
    // Musketeer is ranged, Knight is melee → Musketeer outranges.
    expect(String(r.range)).toMatch(/Musketeer/);
  });
});

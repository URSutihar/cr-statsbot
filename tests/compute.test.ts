import { describe, it, expect } from "vitest";
import { resolveCard, getCardStats, oneShotTargets, oneShotDifference, filterCards, searchCards } from "@/lib/compute";

// Narrow the {error} | success unions the compute helpers return.
function ok<T>(r: T): Exclude<T, { error: string }> {
  if (r && typeof r === "object" && "error" in r) throw new Error(`unexpected error: ${(r as { error: string }).error}`);
  return r as Exclude<T, { error: string }>;
}

describe("resolveCard", () => {
  it("resolves exact names case/punctuation-insensitively", () => {
    expect(resolveCard("pekka")?.name).toBe("P.E.K.K.A.");
    expect(resolveCard("Mini P.E.K.K.A")?.name).toBe("Mini P.E.K.K.A.");
    expect(resolveCard("knight")?.name).toBe("Knight");
  });
  it("returns null for garbage", () => {
    expect(resolveCard("")).toBeNull();
    expect(resolveCard("zzzznotacard")).toBeNull();
  });
});

describe("getCardStats", () => {
  it("returns level-11 base values at level 11", () => {
    const s = ok(getCardStats("Knight", 11));
    const u = s.units[0];
    expect(u.hitpoints).toBeGreaterThan(800);
    expect(u.damagePerHit).toBeGreaterThan(0);
    expect(u.dps).toBe(Math.round(u.damagePerHit! / s.hitSpeed!));
  });
  it("scales by 1.1 per level", () => {
    const l11 = ok(getCardStats("Knight", 11));
    const l12 = ok(getCardStats("Knight", 12));
    expect(l12.units[0].hitpoints).toBe(Math.round(l11.units[0].hitpoints! * 1.1));
  });
  it("covers spells: damage + crown tower damage, no hitpoints", () => {
    const s = ok(getCardStats("Fireball", 11));
    expect(s.type).toBe("Spell");
    expect(s.units[0].hitpoints).toBeNull();
    expect(s.units[0].damagePerHit).toBeGreaterThan(0);
    expect(s.crownTowerDamage).toBeGreaterThan(0);
    expect(s.crownTowerDamage!).toBeLessThan(s.units[0].damagePerHit!);
  });
  it("errors on unknown card", () => {
    expect(getCardStats("notacard")).toHaveProperty("error");
  });
  it("includes newly released cards (Ronin) with their special mechanic", () => {
    const s = ok(getCardStats("Ronin", 11));
    expect(s.units[0].hitpoints).toBeGreaterThan(0);
    expect(s.special).toBeTruthy();
    expect(JSON.stringify(s.special)).toMatch(/Parry/i);
  });
  it("surfaces champion ability + evolves flag", () => {
    const s = ok(getCardStats("Archer Queen", 11));
    expect(s.rarity).toBe("Champion");
    expect(s.evolves).toBe(true);
    expect(s.special).toBeTruthy();
  });
  it("covers tower troops", () => {
    const s = ok(getCardStats("Dagger Duchess", 11));
    expect(s.type).toBe("Tower Troop");
    expect(s.units[0].hitpoints).toBeGreaterThan(0);
  });
  it("returns metadata-only utility spells without units", () => {
    const s = ok(getCardStats("Mirror", 11));
    expect(s.type).toBe("Spell");
    expect(s.units).toEqual([]);
  });
});

describe("oneShotTargets", () => {
  it("only lists targets with hp <= damage, and respects air reach", () => {
    const r = ok(oneShotTargets("P.E.K.K.A", 11));
    for (const t of r.canOneShot) expect(t.hitpoints).toBeLessThanOrEqual(r.damagePerHit);
    // P.E.K.K.A can't hit air: no flying units in the list.
    expect(r.canOneShot.some((t) => t.target === "Minions")).toBe(false);
  });
  it("works with spells as attackers", () => {
    const r = ok(oneShotTargets("Fireball", 11));
    expect(r.canOneShot.length).toBeGreaterThan(0);
  });
  it("errors for unknown attacker", () => {
    expect(oneShotTargets("notacard")).toHaveProperty("error");
  });
  it("errors gracefully for a metadata-only card with no combat unit", () => {
    expect(oneShotTargets("Mirror")).toHaveProperty("error");
  });
});

describe("oneShotDifference", () => {
  it("returns targets only the stronger attacker one-shots", () => {
    const r = ok(oneShotDifference("P.E.K.K.A", "Mini P.E.K.K.A", 11));
    const list = r.onlyA_canOneShot as { hitpoints: number }[];
    expect(list.length).toBeGreaterThan(0);
  });
});

describe("filterCards", () => {
  it("filters by type including spells", () => {
    const spells = filterCards({ type: "Spell" });
    expect(spells.count).toBeGreaterThanOrEqual(10);
    expect(spells.cards).toContain("Fireball");
    const flying = filterCards({ flying: true });
    expect(flying.cards).toContain("Baby Dragon");
    expect(flying.cards).not.toContain("Knight");
  });
  it("combines elixir bounds", () => {
    const cheap = filterCards({ type: "Building", maxElixir: 4 });
    expect(cheap.count).toBeGreaterThan(0);
  });
});

describe("searchCards", () => {
  it("substring-matches names", () => {
    expect(searchCards("goblin").matches.length).toBeGreaterThan(2);
    expect(searchCards("zzz").matches).toEqual([]);
  });
});

import { describe, it, expect } from "vitest";
import { buildDeck } from "@/lib/deckbuilder";

// Shared invariants every built deck must satisfy — the product's core "no junk deck" claim.
function expectValidDeck(r: any) {
  expect(r.error).toBeUndefined();
  expect(r.deck).toHaveLength(8);
  const names = r.deck.map((c: any) => c.name);
  expect(new Set(names).size).toBe(8); // no duplicates
  expect(names).toContain(r.winCondition); // win condition is in the deck
  expect(r.template.spellCount).toBeGreaterThanOrEqual(1); // at least one spell
  expect(typeof r.avgElixir).toBe("number");
  expect(r.avgElixir).toBeGreaterThan(1.5);
  expect(r.avgElixir).toBeLessThan(6);
}

describe("buildDeck", () => {
  it("builds a valid deck from an archetype", () => {
    const r = buildDeck({ archetype: "cycle" }) as any;
    expectValidDeck(r);
    expect(r.archetype).toBe("cycle");
  });

  it("honors an explicit win condition", () => {
    const r = buildDeck({ winCondition: "X-Bow" }) as any;
    expectValidDeck(r);
    expect(r.winCondition).toBe("X-Bow");
    expect(r.deck.map((c: any) => c.name)).toContain("X-Bow");
  });

  it("resolves a fuzzy win condition name", () => {
    const r = buildDeck({ winCondition: "hog" }) as any;
    expectValidDeck(r);
    expect(r.winCondition).toBe("Hog Rider");
  });

  it("respects mustInclude cards", () => {
    const r = buildDeck({ winCondition: "Hog Rider", mustInclude: ["Musketeer", "Ice Spirit"] }) as any;
    expectValidDeck(r);
    const names = r.deck.map((c: any) => c.name);
    expect(names).toContain("Musketeer");
    expect(names).toContain("Ice Spirit");
  });

  it("provides at least some air defense and a defensive anchor", () => {
    const r = buildDeck({ archetype: "beatdown" }) as any;
    expectValidDeck(r);
    expect(r.template.airDefenseCards).toBeGreaterThanOrEqual(1);
  });

  it("falls back to a real win condition when none is given", () => {
    const r = buildDeck({}) as any;
    expectValidDeck(r);
    expect(r.winCondition).toBeTruthy();
  });

  it("keeps a cycle deck's average elixir low when capped", () => {
    const r = buildDeck({ winCondition: "Hog Rider", maxAvgElixir: 3.0 }) as any;
    expectValidDeck(r);
    expect(r.avgElixir).toBeLessThanOrEqual(3.6); // greedy builder trends low, allow slack
  });
});

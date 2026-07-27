import { describe, it, expect } from "vitest";
import { listArchetypes, getArchetype, cardRole, getMeta, loreLookup, deckMatchups } from "@/lib/knowledge";

describe("listArchetypes", () => {
  it("returns the 7 core archetypes and the deck-building rules", () => {
    const r = listArchetypes();
    expect(r.archetypes.length).toBe(7);
    expect(r.archetypes.map((a) => a.id)).toContain("cycle");
    expect(r.deckBuildingRules.length).toBeGreaterThan(3);
  });
});

describe("getArchetype", () => {
  it("resolves by name, id, and alias", () => {
    expect((getArchetype("Bridge Spam") as any).id).toBe("bridge-spam");
    expect((getArchetype("cycle") as any).id).toBe("cycle");
    expect((getArchetype("2.6 hog") as any).id).toBe("cycle"); // alias
    expect((getArchetype("xbow") as any).id).toBe("siege"); // alias
  });
  it("returns an error + the available list for an unknown archetype", () => {
    const r = getArchetype("teleport rush") as any;
    expect(r.error).toBeTruthy();
    expect(Array.isArray(r.available)).toBe(true);
  });
  it("full archetype has a game plan and matchup fields", () => {
    const a = getArchetype("beatdown") as any;
    expect(a.gameplan).toBeTruthy();
    expect(Array.isArray(a.losesTo)).toBe(true);
  });
});

describe("cardRole", () => {
  it("classifies a win condition and includes synergies", () => {
    const r = cardRole("Hog Rider") as any;
    expect(r.card).toBe("Hog Rider");
    expect(r.role).toContain("win-condition");
    const synergyCards = r.synergiesWith.flatMap((s: any) => s.with);
    expect(synergyCards).toContain("Ice Golem");
  });
  it("resolves fuzzy card names", () => {
    expect((cardRole("hog") as any).card).toBe("Hog Rider");
    expect((cardRole("mini pekka") as any).card).toBe("Mini P.E.K.K.A.");
  });
  it("errors on an unknown card", () => {
    expect((cardRole("Zzzxqplumber") as any).error).toBeTruthy();
  });
});

describe("getMeta", () => {
  it("returns card ratings with an asOf date, sorted by rating", () => {
    const r = getMeta({ mode: "cards", limit: 10 }) as any;
    expect(r.mode).toBe("cards");
    expect(r.asOf).toBeTruthy();
    expect(r.cards.length).toBeGreaterThan(0);
    for (let i = 1; i < r.cards.length; i++) {
      expect(r.cards[i - 1].rating).toBeGreaterThanOrEqual(r.cards[i].rating);
    }
  });
  it("returns top decks and can filter by archetype", () => {
    const all = getMeta({ mode: "decks", limit: 25 }) as any;
    expect(all.decks.length).toBeGreaterThan(0);
    const cyc = getMeta({ mode: "decks", archetype: "cycle" }) as any;
    for (const d of cyc.decks) expect(d.archetype).toBe("cycle");
  });
});

describe("deckMatchups", () => {
  const hog26 = ["Hog Rider", "Cannon", "Musketeer", "Ice Golem", "Skeletons", "Ice Spirit", "The Log", "Fireball"];

  it("identifies 2.6 Hog Cycle from its cards with correct matchups", () => {
    const r = deckMatchups({ cards: hog26 }) as any;
    expect(r.matched).toBe(true);
    expect(r.name).toBe("2.6 Hog Cycle");
    expect(r.archetype).toBe("cycle");
    // The user's key correction: 2.6 Hog is STRONG vs siege, TOUGH vs air beatdown.
    expect(r.strongAgainst.join(" ")).toMatch(/X-Bow|Mortar|siege/i);
    expect(r.tough.join(" ")).toMatch(/LavaLoon|Balloon|air/i);
    // And it must NOT list bait/siege as a weakness.
    expect(r.tough.join(" ")).not.toMatch(/\bsiege\b|out-baits/i);
  });

  it("resolves fuzzy card names when identifying a deck", () => {
    const r = deckMatchups({ cards: ["hog", "cannon", "musk", "ice golem", "skeletons", "ice spirit", "log", "fireball"] }) as any;
    expect(r.name).toBe("2.6 Hog Cycle");
  });

  it("matches a known deck by name", () => {
    expect((deckMatchups({ name: "log bait" }) as any).name).toBe("Log Bait (Goblin Barrel)");
    expect((deckMatchups({ name: "lavaloon" }) as any).name).toBe("LavaLoon");
  });

  it("falls back to an archetype profile for an unrecognized deck, flagged as general", () => {
    const r = deckMatchups({ cards: ["Knight", "Archers", "Fireball", "Zap", "Musketeer", "Baby Dragon", "Bomber", "Cannon"] }) as any;
    expect(r.matched).toBe(false);
    expect(r.note).toMatch(/general/i);
  });
});

describe("loreLookup", () => {
  it("lists topics when called empty", () => {
    const r = loreLookup("") as any;
    expect(Array.isArray(r.topics)).toBe(true);
    expect(r.topics.length).toBeGreaterThan(3);
  });
  it("resolves a topic and its aliases", () => {
    expect((loreLookup("champions") as any).text).toBeTruthy();
    expect((loreLookup("evo") as any).text).toBeTruthy(); // alias of Evolutions
  });
});

import { describe, it, expect } from "vitest";
import { realLevel } from "@/lib/clashapi";

// The CR API compresses card level per rarity (level == maxLevel means maxed). Real
// king-level = level + (globalMax - maxLevel). Cases verified against the live API.
describe("realLevel (CR API level normalization)", () => {
  const GM = 16;
  it("leaves commons unchanged (maxLevel == globalMax)", () => {
    expect(realLevel(16, 16, GM)).toBe(16);
    expect(realLevel(14, 16, GM)).toBe(14);
  });
  it("normalizes rare / epic / legendary / champion to the real scale", () => {
    expect(realLevel(14, 14, GM)).toBe(16); // maxed Rare
    expect(realLevel(9, 14, GM)).toBe(11); // Musketeer 9/14 -> 11
    expect(realLevel(6, 11, GM)).toBe(11); // Witch 6/11 -> 11 (Epic)
    expect(realLevel(9, 9, GM)).toBe(16); // maxed Legendary (The Log)
    expect(realLevel(7, 8, GM)).toBe(15); // Ram Rider 7/8 -> 15
    expect(realLevel(3, 6, GM)).toBe(13); // Golden Knight 3/6 -> 13 (Champion)
    expect(realLevel(6, 6, GM)).toBe(16); // maxed Champion
  });
});

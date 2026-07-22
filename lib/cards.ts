import data from "@/data/cards.json";

type Unit = { unit: string | null; hp: number; damage: number | null };
type Card = {
  name: string;
  type: string;
  rarity: string | null;
  elixir: number | null;
  hitSpeed: number | null;
  targets: string | null;
  flying: boolean;
  count: number | null;
  units: Unit[];
};

const DATASET = data as { fetchedAt: string; scaling: string; cards: Card[] };

// Compact one-line-per-unit table. Small enough (~100 cards) to hand the whole
// thing to the model, which guarantees answers are grounded in current data
// instead of the model's stale training memory.
export function buildStatsTable(): string {
  const rows: string[] = [];
  for (const c of DATASET.cards) {
    for (const u of c.units) {
      const label = u.unit ? `${c.name} (${u.unit})` : c.name;
      rows.push(
        [
          label,
          c.type,
          c.rarity ?? "?",
          c.elixir != null ? `${c.elixir}e` : "?",
          `hpL11=${u.hp}`,
          `dmgL11=${u.damage ?? "?"}`,
          `hit=${c.hitSpeed ?? "?"}s`,
          `hits=${c.targets ?? "?"}`,
          c.flying ? "FLYING" : "ground-unit",
        ].join(" | ")
      );
    }
  }
  return rows.join("\n");
}

export const FETCHED_AT = DATASET.fetchedAt;
export const CARD_COUNT = DATASET.cards.length;

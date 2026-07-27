import data from "@/data/cards.json";
import meta from "@/data/meta.json";

// Timestamp of the last wiki fetch — surfaced to the model so it can state data currency.
export const FETCHED_AT = (data as { fetchedAt: string }).fetchedAt;

// Timestamp of the last meta refresh (derived from top-ranked battlelogs) — so the model
// can honestly say "as of <date>" and flag staleness on meta claims.
export const META_FETCHED_AT = (meta as { fetchedAt: string }).fetchedAt;

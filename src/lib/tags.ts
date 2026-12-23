/**
 * Labels printed by the app for products and storage places.
 * The code comes from the record's id: nothing more to store, and a label stays valid as long as the record exists.
 * TP… = a product, TL… = a place ("lieu"). Manufacturer barcodes are digits only, so they never look like these.
 */
const head = (id: string) => id.replace(/-/g, "").slice(0, 8);

export const productTag = (id: string) => `TP${head(id).toUpperCase()}`;
export const placeTag = (id: string) => `TL${head(id).toUpperCase()}`;

export function readTag(code: string): { kind: "product" | "place"; key: string } | null {
  const m = /^T([PL])([0-9A-F]{8})$/.exec(code.trim().toUpperCase());
  return m ? { kind: m[1] === "P" ? "product" : "place", key: m[2].toLowerCase() } : null;
}

/** Finds the record a label points to. Two records with the same first 8 characters: none is returned, never a guess. */
export function findByTag<T extends { id: string }>(list: T[], key: string): T | null {
  const hits = list.filter((x) => head(x.id).toLowerCase() === key);
  return hits.length === 1 ? hits[0] : null;
}

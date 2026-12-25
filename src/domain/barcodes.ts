import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { locations, productBarcodes, products, stockBalances } from "@/db/schema";
import { postMovements, StockError, type MovementInput } from "./stock";
import type { Actor } from "./stock-ops";
import { round4 } from "./units";

/** Scanners sometimes add spaces or a trailing return; codes are kept as plain text. */
export function cleanCode(raw: string): string {
  return raw.replace(/[\s\u0000-\u001f]/g, "").slice(0, 64);
}

export async function saveBarcode(
  db: Database,
  organizationId: string,
  input: { code: string; productId: string; unitsPerScan: number; label: string },
) {
  const code = cleanCode(input.code);
  if (code.length < 3) throw new StockError("Code-barres trop court");
  if (!(input.unitsPerScan > 0)) throw new StockError("Indiquez combien ce code contient");
  const [p] = await db.select({ id: products.id }).from(products)
    .where(and(eq(products.id, input.productId), eq(products.organizationId, organizationId)));
  if (!p) throw new StockError("Produit introuvable");
  const [taken] = await db.select({ id: productBarcodes.id }).from(productBarcodes)
    .where(and(eq(productBarcodes.organizationId, organizationId), eq(productBarcodes.code, code)));
  if (taken) throw new StockError("Ce code-barres est déjà enregistré");
  const [row] = await db.insert(productBarcodes).values({
    organizationId, productId: p.id, code, unitsPerScan: String(round4(input.unitsPerScan)), label: input.label.trim().slice(0, 60) || "Article",
  }).returning();
  return row;
}

export type ScanMode = "IN" | "OUT";

/**
 * Turn a list of scans into stock movements, all or nothing.
 * IN: a delivery valued at the product's current average cost (the price can be corrected later from the product page).
 * OUT: used in the kitchen or at the bar; refused if more than the stock would leave.
 * With `placeId`, everything enters or leaves that place only; without it, the product's main place.
 */
export async function applyScans(db: Database, actor: Actor, mode: ScanMode, lines: { productId: string; units: number }[], placeId?: string) {
  const merged = new Map<string, number>();
  for (const l of lines) {
    if (!(l.units > 0) || !Number.isFinite(l.units)) throw new StockError("Quantité invalide");
    merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.units);
  }
  if (merged.size === 0) throw new StockError("Rien à enregistrer : scannez au moins un article");
  const prods = await db.select({ id: products.id, name: products.name, loc: products.defaultLocationId, avg: products.avgCost }).from(products)
    .where(and(eq(products.organizationId, actor.organizationId), inArray(products.id, [...merged.keys()])));
  if (prods.length !== merged.size) throw new StockError("Produit introuvable");
  const bal = await db.select({ id: stockBalances.productId, q: sql<string>`SUM(${stockBalances.quantity})` }).from(stockBalances)
    .where(inArray(stockBalances.productId, [...merged.keys()])).groupBy(stockBalances.productId);

  let place: { id: string; name: string } | undefined;
  if (placeId) {
    [place] = await db.select({ id: locations.id, name: locations.name }).from(locations)
      .where(and(eq(locations.id, placeId), eq(locations.organizationId, actor.organizationId), eq(locations.isActive, true)));
    if (!place) throw new StockError("Département introuvable");
  }
  const inPlace = place ? await db.select({ id: stockBalances.productId, q: stockBalances.quantity }).from(stockBalances)
    .where(and(eq(stockBalances.locationId, place.id), inArray(stockBalances.productId, [...merged.keys()]))) : [];

  const moves: MovementInput[] = [];
  for (const p of prods) {
    const units = round4(merged.get(p.id)!);
    const loc = place?.id ?? p.loc;
    if (!loc) throw new StockError(`« ${p.name} » n'a pas d'emplacement de stockage`);
    if (mode === "OUT" && place) {
      const have = Number(inPlace.find((b) => b.id === p.id)?.q ?? 0);
      if (units > have + 1e-9) throw new StockError(`Il n'y a pas assez de « ${p.name} » dans « ${place.name} ».`);
    } else if (mode === "OUT") {
      const have = Number(bal.find((b) => b.id === p.id)?.q ?? 0);
      if (units > have + 1e-9) throw new StockError(`Pas assez de « ${p.name} » en stock. Corrigez d'abord le stock si le compte est faux.`);
    }
    moves.push({
      ...actor, productId: p.id, locationId: loc, exact: !!place,
      type: mode === "IN" ? "PURCHASE_RECEIPT" : "MANUAL_CONSUMPTION",
      quantity: mode === "IN" ? units : -units,
      unitCost: mode === "IN" ? Number(p.avg) : undefined,
      reference: mode === "IN" ? "Entrée par scan" : "Sortie par scan",
      notes: mode === "IN" ? "Valorisée au coût moyen" : undefined,
      sourceType: "SCAN",
    });
  }
  return db.transaction((tx) => postMovements(tx, moves));
}

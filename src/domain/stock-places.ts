import { and, asc, eq, sql, inArray } from "drizzle-orm";
import type { Database } from "@/db/client";
import * as s from "@/db/schema";
import { postMovements, StockError } from "./stock";
import type { Actor } from "./stock-ops";
import { round4 } from "./units";

/**
 * Stock places (chambre froide, frigo, cuisine…): where each part of a product is.
 * The product's main place is where sales and kitchen use take from first.
 */

export interface PlaceBalance { locationId: string; name: string; quantity: number; main: boolean }

/** Every place of the restaurant with what it holds of this product (0 when nothing). */
export async function placeBalances(db: Database, organizationId: string, productId: string): Promise<PlaceBalance[]> {
  const r = await db.execute<{ id: string; name: string; qty: string; main: boolean }>(sql`
    SELECT l.id, l.name, COALESCE(b.quantity, 0) AS qty, (p.default_location_id = l.id) AS main
    FROM products p
    JOIN locations l ON l.organization_id = p.organization_id
    LEFT JOIN stock_balances b ON b.product_id = p.id AND b.location_id = l.id
    WHERE p.id = ${productId} AND p.organization_id = ${organizationId} AND (l.is_active OR COALESCE(b.quantity, 0) <> 0)
    ORDER BY l.created_at`);
  return r.rows.map((x) => ({ locationId: x.id, name: x.name, quantity: Number(x.qty), main: String(x.main) === "true" || String(x.main) === "t" }));
}

/** Déplacer du stock d'un lieu à un autre. Le stock total et sa valeur ne changent pas. */
export async function transferStock(
  db: Database,
  actor: Actor,
  input: { productId: string; fromLocationId: string; toLocationId: string; quantity: number; notes?: string; reference?: string; occurredAt?: Date },
) {
  if (!(input.quantity > 0)) throw new StockError("La quantité doit être positive");
  if (input.fromLocationId === input.toLocationId) throw new StockError("Choisissez deux lieux différents");
  const places = await placeBalances(db, actor.organizationId, input.productId);
  const from = places.find((p) => p.locationId === input.fromLocationId);
  const to = places.find((p) => p.locationId === input.toLocationId);
  if (!from || !to) throw new StockError("Lieu de stockage introuvable");
  if (input.quantity > from.quantity + 1e-9) throw new StockError(`Il n'y a pas assez de stock dans « ${from.name} ».`);
  const base = { ...actor, productId: input.productId, type: "STOCK_TRANSFER" as const, occurredAt: input.occurredAt ?? new Date(), reference: input.reference ?? `${from.name} → ${to.name}`, notes: input.notes, sourceType: "TRANSFER" };
  return postMovements(db, [
    { ...base, locationId: from.locationId, quantity: -round4(input.quantity) },
    { ...base, locationId: to.locationId, quantity: round4(input.quantity) },
  ]);
}

/**
 * Several products moved together from one place to another (scanned one after the other).
 * Everything is checked before the first line is written: either all the lines move, or none.
 */
export async function transferMany(db: Database, actor: Actor, input: { fromLocationId: string; toLocationId: string; lines: { productId: string; quantity: number }[]; notes?: string }) {
  if (input.fromLocationId === input.toLocationId) throw new StockError("Choisissez deux lieux différents");
  const merged = new Map<string, number>();
  for (const l of input.lines) {
    if (!(l.quantity > 0) || !Number.isFinite(l.quantity)) throw new StockError("Quantité invalide");
    merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.quantity);
  }
  if (merged.size === 0) throw new StockError("Rien à déplacer : scannez au moins un article");
  const names = await db.select({ id: s.products.id, name: s.products.name }).from(s.products)
    .where(and(eq(s.products.organizationId, actor.organizationId), inArray(s.products.id, [...merged.keys()])));
  if (names.length !== merged.size) throw new StockError("Produit introuvable");
  for (const [productId, quantity] of merged) {
    const places = await placeBalances(db, actor.organizationId, productId);
    const from = places.find((p) => p.locationId === input.fromLocationId);
    if (!from || !places.some((p) => p.locationId === input.toLocationId)) throw new StockError("Lieu de stockage introuvable");
    if (quantity > from.quantity + 1e-9) throw new StockError(`Il n'y a pas assez de « ${names.find((n) => n.id === productId)!.name} » dans « ${from.name} ». Rien n'a été déplacé.`);
  }
  // One movement id per product, so the whole move can be cancelled.
  return db.transaction(async (tx) => {
    const ids: string[] = [];
    for (const [productId, quantity] of merged) {
      const [m] = await transferStock(tx as unknown as Database, actor, { productId, fromLocationId: input.fromLocationId, toLocationId: input.toLocationId, quantity, notes: input.notes });
      ids.push(m.id);
    }
    return ids;
  });
}

export interface SplitPart { locationId: string; quantity: number }

/** Checks a split before anything is written: known places, positive parts, not more than what came in. */
export async function checkSplit(db: Database, organizationId: string, received: number, parts: SplitPart[], direct: number, productId?: string) {
  const locs = await db.select({ id: s.locations.id }).from(s.locations).where(and(eq(s.locations.organizationId, organizationId), eq(s.locations.isActive, true)));
  for (const p of parts) {
    if (!(p.quantity > 0)) throw new StockError("Chaque part doit être positive");
    if (!locs.some((l) => l.id === p.locationId)) throw new StockError("Lieu de stockage introuvable");
  }
  if (direct < 0) throw new StockError("La consommation directe ne peut pas être négative");
  const total = round4(parts.reduce((a, p) => a + p.quantity, 0) + direct);
  if (total > received + 1e-6) throw new StockError("Vous répartissez plus que la quantité reçue");
  // The parts leave the main place after the entry. If that place was below zero (sold without a purchase),
  // the entry first fills the hole: refuse now, before anything is written, instead of failing half-way.
  if (productId && total > 0) {
    const main = (await placeBalances(db, organizationId, productId)).find((p) => p.main);
    const leaving = round4(parts.filter((p) => p.locationId !== main?.locationId).reduce((a, p) => a + p.quantity, 0) + direct);
    if (main && leaving > main.quantity + received + 1e-6) {
      throw new StockError(`Le stock de « ${main.name} » était en dessous de zéro : cet achat le remet d'abord à niveau. Répartissez moins, ou corrigez d'abord le stock.`);
    }
  }
}

/**
 * Après une entrée dans le lieu principal : envoie chaque part dans son lieu
 * et sort tout de suite ce qui est consommé directement.
 */
export async function splitReceived(db: Database, actor: Actor, input: { productId: string; parts: SplitPart[]; direct: number; reference?: string }) {
  const [p] = await db.select({ main: s.products.defaultLocationId }).from(s.products)
    .where(and(eq(s.products.id, input.productId), eq(s.products.organizationId, actor.organizationId)));
  if (!p?.main) throw new StockError("Produit introuvable");
  // Each part gets its own instant, so that one of them can be cancelled alone later.
  const t0 = Date.now();
  let i = 0;
  for (const part of input.parts) {
    if (part.locationId === p.main) continue;
    await transferStock(db, actor, { productId: input.productId, fromLocationId: p.main, toLocationId: part.locationId, quantity: part.quantity, occurredAt: new Date(t0 + i++), reference: input.reference ?? "Répartition à l'arrivée" });
  }
  if (input.direct > 0) {
    await postMovements(db, [{
      ...actor, productId: input.productId, locationId: p.main, type: "MANUAL_CONSUMPTION", quantity: -round4(input.direct), exact: true,
      reference: "Consommation directe", notes: "Utilisé dès l'arrivée", sourceType: "MANUAL",
    }]);
  }
}

/** Changer le lieu principal d'un produit (là où les ventes prennent en premier). */
export async function setMainPlace(db: Database, organizationId: string, productId: string, locationId: string) {
  const [l] = await db.select({ id: s.locations.id }).from(s.locations).where(and(eq(s.locations.id, locationId), eq(s.locations.organizationId, organizationId), eq(s.locations.isActive, true)));
  if (!l) throw new StockError("Lieu de stockage introuvable");
  await db.update(s.products).set({ defaultLocationId: locationId, updatedAt: new Date() }).where(and(eq(s.products.id, productId), eq(s.products.organizationId, organizationId)));
}

export async function listPlaces(db: Database, organizationId: string) {
  return db.select({ id: s.locations.id, name: s.locations.name }).from(s.locations).where(and(eq(s.locations.organizationId, organizationId), eq(s.locations.isActive, true))).orderBy(asc(s.locations.createdAt));
}

/**
 * Retirer un lieu de la liste. Refusé tant qu'il contient du stock ou qu'il est le lieu principal d'un produit.
 * Son historique reste : le lieu est seulement masqué.
 */
export async function removePlace(db: Database, organizationId: string, locationId: string) {
  const places = await listPlaces(db, organizationId);
  const place = places.find((p) => p.id === locationId);
  if (!place) throw new StockError("Lieu de stockage introuvable");
  if (places.length === 1) throw new StockError("Gardez au moins un lieu de stockage.");
  const [{ n: holding }] = (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM stock_balances WHERE location_id = ${locationId} AND quantity <> 0`)).rows;
  if (holding > 0) throw new StockError(`« ${place.name} » contient encore ${holding} produit${holding > 1 ? "s" : ""}. Déplacez ce stock d'abord.`);
  const [{ n: main }] = (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM products WHERE default_location_id = ${locationId} AND is_active`)).rows;
  if (main > 0) throw new StockError(`« ${place.name} » est le lieu principal de ${main} produit${main > 1 ? "s" : ""}. Choisissez-leur d'abord un autre lieu principal.`);
  // Hidden products may still point to it: send them to another place.
  const other = places.find((p) => p.id !== locationId)!;
  await db.update(s.products).set({ defaultLocationId: other.id }).where(and(eq(s.products.organizationId, organizationId), eq(s.products.defaultLocationId, locationId)));
  await db.update(s.locations).set({ isActive: false, updatedAt: new Date() }).where(eq(s.locations.id, locationId));
  return place;
}

import { and, asc, eq, sql } from "drizzle-orm";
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
    WHERE p.id = ${productId} AND p.organization_id = ${organizationId}
    ORDER BY l.created_at`);
  return r.rows.map((x) => ({ locationId: x.id, name: x.name, quantity: Number(x.qty), main: String(x.main) === "true" || String(x.main) === "t" }));
}

/** Déplacer du stock d'un lieu à un autre. Le stock total et sa valeur ne changent pas. */
export async function transferStock(
  db: Database,
  actor: Actor,
  input: { productId: string; fromLocationId: string; toLocationId: string; quantity: number; notes?: string; reference?: string },
) {
  if (!(input.quantity > 0)) throw new StockError("La quantité doit être positive");
  if (input.fromLocationId === input.toLocationId) throw new StockError("Choisissez deux lieux différents");
  const places = await placeBalances(db, actor.organizationId, input.productId);
  const from = places.find((p) => p.locationId === input.fromLocationId);
  const to = places.find((p) => p.locationId === input.toLocationId);
  if (!from || !to) throw new StockError("Lieu de stockage introuvable");
  if (input.quantity > from.quantity + 1e-9) throw new StockError(`Il n'y a pas assez de stock dans « ${from.name} ».`);
  const base = { ...actor, productId: input.productId, type: "STOCK_TRANSFER" as const, occurredAt: new Date(), reference: input.reference ?? `${from.name} → ${to.name}`, notes: input.notes, sourceType: "TRANSFER" };
  return postMovements(db, [
    { ...base, locationId: from.locationId, quantity: -round4(input.quantity) },
    { ...base, locationId: to.locationId, quantity: round4(input.quantity) },
  ]);
}

export interface SplitPart { locationId: string; quantity: number }

/** Checks a split before anything is written: known places, positive parts, not more than what came in. */
export async function checkSplit(db: Database, organizationId: string, received: number, parts: SplitPart[], direct: number, productId?: string) {
  const locs = await db.select({ id: s.locations.id }).from(s.locations).where(eq(s.locations.organizationId, organizationId));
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
  for (const part of input.parts) {
    if (part.locationId === p.main) continue;
    await transferStock(db, actor, { productId: input.productId, fromLocationId: p.main, toLocationId: part.locationId, quantity: part.quantity, reference: input.reference ?? "Répartition à l'arrivée" });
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
  const [l] = await db.select({ id: s.locations.id }).from(s.locations).where(and(eq(s.locations.id, locationId), eq(s.locations.organizationId, organizationId)));
  if (!l) throw new StockError("Lieu de stockage introuvable");
  await db.update(s.products).set({ defaultLocationId: locationId, updatedAt: new Date() }).where(and(eq(s.products.id, productId), eq(s.products.organizationId, organizationId)));
}

export async function listPlaces(db: Database, organizationId: string) {
  return db.select({ id: s.locations.id, name: s.locations.name }).from(s.locations).where(eq(s.locations.organizationId, organizationId)).orderBy(asc(s.locations.createdAt));
}

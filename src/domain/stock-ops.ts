import { and, eq, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { locations, products, stockBalances, stockMovements, units, wasteRecords } from "@/db/schema";
import { postMovements, reverseMovement, StockError, type MovementType } from "./stock";
import { purchasePriceToStockCost, purchaseToStock, round4 } from "./units";

/**
 * Everyday stock operations, expressed the way staff think about them.
 * Each one ends in ledger movements through postMovements — never a direct
 * balance edit.
 */

export interface Actor {
  organizationId: string;
  restaurantId: string;
  userId?: string;
}

/** People type kg / L / pièces; the ledger stores g / ml / pc. */
export function displayUnit(stockUnit: string): { label: string; factor: number } {
  if (stockUnit === "g") return { label: "kg", factor: 1000 };
  if (stockUnit === "ml") return { label: "L", factor: 1000 };
  return { label: stockUnit === "pc" ? "pièces" : stockUnit, factor: 1 };
}

export async function loadProduct(db: Database, organizationId: string, productId: string) {
  const [row] = await db
    .select({ p: products, unit: units.code })
    .from(products)
    .innerJoin(units, eq(units.id, products.stockUnitId))
    .where(and(eq(products.id, productId), eq(products.organizationId, organizationId)));
  if (!row) throw new StockError("Produit introuvable");
  const [bal] = await db
    .select({ q: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)` })
    .from(stockBalances)
    .where(eq(stockBalances.productId, productId));
  if (!row.p.defaultLocationId) throw new StockError("Ce produit n'a pas d'emplacement de stockage");
  return { ...row.p, unit: row.unit, quantity: Number(bal.q), locationId: row.p.defaultLocationId };
}

/** Entrée : N colis au prix P le colis → quantité et coût en unité de stock. */
export async function receiveStock(
  db: Database,
  actor: Actor,
  input: { productId: string; packs: number; pricePerPack: number; reference?: string; occurredAt?: Date },
) {
  if (!(input.packs > 0)) throw new StockError("Le nombre de colis doit être positif");
  if (!(input.pricePerPack >= 0)) throw new StockError("Prix invalide");
  const p = await loadProduct(db, actor.organizationId, input.productId);
  const factor = Number(p.conversionFactor);
  const [m] = await postMovements(db, [{
    ...actor, productId: p.id, locationId: p.locationId, type: "PURCHASE_RECEIPT",
    quantity: purchaseToStock(input.packs, factor),
    unitCost: purchasePriceToStockCost(input.pricePerPack, factor),
    occurredAt: input.occurredAt, reference: input.reference || "Entrée de stock",
    notes: `${input.packs} × ${p.purchaseUnitLabel}`, sourceType: "MANUAL",
  }]);
  return m;
}

export type RemovalReason = "USED" | "EXPIRED" | "SPOILED" | "PREPARATION" | "OVERPRODUCTION" | "BROKEN" | "LOST" | "OTHER";

/** Sortie : consommation interne, perte ou casse. Refuses to go below zero. */
export async function removeStock(
  db: Database,
  actor: Actor,
  input: { productId: string; quantity: number; reason: RemovalReason; notes?: string; occurredAt?: Date; /** take it from this place only */ placeId?: string },
) {
  if (!(input.quantity > 0)) throw new StockError("La quantité doit être positive");
  const p = await loadProduct(db, actor.organizationId, input.productId);
  if (input.quantity > p.quantity + 1e-9) {
    throw new StockError("Impossible de sortir plus que le stock disponible. Corrigez d'abord le stock si le compte est faux.");
  }
  if (input.placeId) {
    const [place] = await db.select({ name: locations.name, q: stockBalances.quantity }).from(locations)
      .leftJoin(stockBalances, and(eq(stockBalances.locationId, locations.id), eq(stockBalances.productId, p.id)))
      .where(and(eq(locations.id, input.placeId), eq(locations.organizationId, actor.organizationId), eq(locations.isActive, true)));
    if (!place) throw new StockError("Département introuvable");
    if (input.quantity > Number(place.q ?? 0) + 1e-9) throw new StockError(`Il n'y a pas assez de « ${p.name} » dans « ${place.name} ».`);
  }
  const locationId = input.placeId ?? p.locationId;
  const type: MovementType = input.reason === "USED" ? "MANUAL_CONSUMPTION" : input.reason === "BROKEN" ? "BREAKAGE" : "WASTE";
  let sourceId: string | undefined;
  if (type !== "MANUAL_CONSUMPTION") {
    const [w] = await db.insert(wasteRecords).values({
      organizationId: actor.organizationId, restaurantId: actor.restaurantId, productId: p.id, locationId,
      quantity: String(input.quantity), reason: input.reason as Exclude<RemovalReason, "USED">,
      estimatedLoss: String(round4(input.quantity * Number(p.avgCost))), responsibleUserId: actor.userId,
      occurredAt: input.occurredAt ?? new Date(), notes: input.notes,
    }).returning();
    sourceId = w.id;
  }
  const [m] = await postMovements(db, [{
    ...actor, productId: p.id, locationId, exact: !!input.placeId, type, quantity: -input.quantity,
    occurredAt: input.occurredAt, reference: input.notes || undefined, notes: input.notes,
    sourceType: type === "MANUAL_CONSUMPTION" ? "MANUAL" : "WASTE", sourceId,
  }]);
  return m;
}

/** Correction après comptage : écrit seulement l'écart, comme ajustement d'inventaire. */
export async function adjustToCount(
  db: Database,
  actor: Actor,
  input: { productId: string; countedQuantity: number; notes?: string },
) {
  if (!(input.countedQuantity >= 0)) throw new StockError("La quantité comptée ne peut pas être négative");
  const p = await loadProduct(db, actor.organizationId, input.productId);
  const diff = round4(input.countedQuantity - p.quantity);
  if (diff === 0) return null;
  const [m] = await postMovements(db, [{
    ...actor, productId: p.id, locationId: p.locationId, type: "INVENTORY_ADJUSTMENT", quantity: diff,
    reference: "Correction après comptage", notes: input.notes, sourceType: "COUNT",
  }]);
  return m;
}

/** Movements a person entered by hand. Only these can be cancelled from the screen. */
export const CANCELLABLE_SOURCES = ["MANUAL", "WASTE", "COUNT", "OPENING", "TRANSFER", "SCAN"];

/**
 * Annuler une saisie : écrit le mouvement inverse (l'historique reste intact).
 * Refused when it was not typed by hand, was already cancelled, or would leave a negative stock.
 */
export async function cancelMovement(db: Database, actor: Actor, movementId: string) {
  const [m] = await db.select().from(stockMovements)
    .where(and(eq(stockMovements.id, movementId), eq(stockMovements.organizationId, actor.organizationId)));
  if (!m) throw new StockError("Mouvement introuvable");
  if (m.type === "REVERSAL") throw new StockError("Une annulation ne peut pas être annulée");
  if (!CANCELLABLE_SOURCES.includes(m.sourceType ?? "")) {
    throw new StockError("Ce mouvement vient d'une vente, d'une livraison ou d'un inventaire : annulez-le depuis sa page.");
  }
  // One entry taken from several places, or the two sides of a transfer, are several lines: cancel them together.
  const twins = await db.select().from(stockMovements).where(sql`${stockMovements.productId} = ${m.productId} AND ${stockMovements.type} = ${m.type} AND ${stockMovements.id} <> ${m.id}
    AND ${stockMovements.occurredAt} = ${m.occurredAt.toISOString()}::timestamptz
    AND ${stockMovements.sourceType} = ${m.sourceType} AND ${stockMovements.sourceId} IS NOT DISTINCT FROM ${m.sourceId}::uuid
    AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = ${stockMovements.id})`);
  const group = [m, ...twins];
  const p = await loadProduct(db, actor.organizationId, m.productId);
  if (p.quantity - group.reduce((a, x) => a + Number(x.quantity), 0) < -1e-9) {
    throw new StockError("Impossible d'annuler : une partie de ce stock a déjà été utilisée.");
  }
  // What came into a place can only be taken back from that place: if it was moved or used since, it would go below zero.
  for (const x of group) {
    if (!(Number(x.quantity) > 0)) continue;
    const [here] = await db.select({ q: stockBalances.quantity, name: locations.name }).from(stockBalances)
      .innerJoin(locations, eq(locations.id, stockBalances.locationId))
      .where(and(eq(stockBalances.productId, x.productId), eq(stockBalances.locationId, x.locationId)));
    if (Number(here?.q ?? 0) - Number(x.quantity) < -1e-9) {
      throw new StockError(`Impossible d'annuler : ce stock n'est plus dans « ${here?.name ?? "ce lieu"} ». Remettez-le d'abord avec « Déplacer ».`);
    }
  }
  let rev = null;
  for (const x of group) {
    const r = await reverseMovement(db, x.id, actor.userId, m.type === "STOCK_TRANSFER" ? "Déplacement annulé" : "Saisie annulée");
    rev ??= r;
  }
  if (m.sourceType === "WASTE" && m.sourceId) await db.delete(wasteRecords).where(eq(wasteRecords.id, m.sourceId));
  return rev;
}

/** Cancel everything one save wrote, all or nothing. */
export async function cancelMany(db: Database, actor: Actor, movementIds: string[]) {
  await db.transaction(async (tx) => {
    for (const id of movementIds) await cancelMovement(tx as unknown as Database, actor, id);
  });
}

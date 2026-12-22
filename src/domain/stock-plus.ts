import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import * as s from "@/db/schema";
import { approveCount, loadBook, receiveDelivery, startCount } from "./operations";
import { expandRecipe } from "./recipes";
import { postMovements, reverseMovement, StockError, type MovementInput } from "./stock";
import type { Actor } from "./stock-ops";
import { round4 } from "./units";

/**
 * The daily stock loop on top of the ledger: market purchases, the short
 * evening count, and kitchen preparations kept in stock.
 */

/* ───────────── Direct purchase (market, cash) ───────────── */

export const MARKET_SUPPLIER = "Marché (achat direct)";

export interface PurchaseLine {
  productId: string;
  /** Bought quantity, in stock units (g, ml, pc). */
  quantity: number;
  /** Total paid for this line. */
  total: number;
  expiryDate?: string;
}

/**
 * Achat direct : ce qui a été acheté et payé sur place entre en stock tout de suite.
 * Without a supplier, the purchase is filed under "Marché (achat direct)".
 */
export async function directPurchase(
  db: Database,
  actor: Actor,
  input: { supplierId?: string; lines: PurchaseLine[]; paymentMethod: "CASH" | "CARD" | "TRANSFER" | "CHEQUE"; paidAt?: Date },
) {
  const lines = input.lines.filter((l) => l.quantity > 0);
  if (lines.length === 0) throw new StockError("Ajoutez au moins un produit");
  for (const l of lines) if (!(l.total >= 0) || !Number.isFinite(l.total)) throw new StockError("Prix invalide");
  let supplierId = input.supplierId;
  if (!supplierId) {
    const [m] = await db.select({ id: s.suppliers.id }).from(s.suppliers).where(and(eq(s.suppliers.organizationId, actor.organizationId), eq(s.suppliers.name, MARKET_SUPPLIER)));
    supplierId = m?.id ?? (await db.insert(s.suppliers).values({ organizationId: actor.organizationId, name: MARKET_SUPPLIER, leadTimeDays: 0 }).returning())[0].id;
  }
  const prods = await db.select({ id: s.products.id, factor: s.products.conversionFactor }).from(s.products)
    .where(and(eq(s.products.organizationId, actor.organizationId), inArray(s.products.id, lines.map((l) => l.productId))));
  return receiveDelivery(db, actor, {
    supplierId, paymentMethod: input.paymentMethod, receivedAt: input.paidAt,
    lines: lines.map((l) => {
      const factor = Number(prods.find((p) => p.id === l.productId)?.factor);
      if (!(factor > 0)) throw new StockError("Produit introuvable");
      const packs = l.quantity / factor;
      return { productId: l.productId, packs, pricePerPack: l.total / packs, expiryDate: l.expiryDate, note: "Achat direct" };
    }),
  });
}

/* ───────────── Quick count ───────────── */

/**
 * Comptage rapide : quelques produits comptés et corrigés en une fois.
 * Recorded as a small validated inventory, so it feeds the gap report.
 */
export async function quickCount(db: Database, actor: Actor, entries: { productId: string; counted: number }[], placeId?: string) {
  const list = entries.filter((e) => Number.isFinite(e.counted));
  if (list.length === 0) throw new StockError("Aucune quantité saisie");
  for (const e of list) if (e.counted < 0) throw new StockError("Une quantité comptée ne peut pas être négative");
  const count = await startCount(db, actor, undefined, list.map((e) => e.productId), placeId);
  const items = await db.select().from(s.inventoryCountItems).where(eq(s.inventoryCountItems.inventoryCountId, count.id));
  for (const i of items) {
    const e = list.find((x) => x.productId === i.productId);
    if (e) await db.update(s.inventoryCountItems).set({ countedQuantity: String(round4(e.counted)) }).where(eq(s.inventoryCountItems.id, i.id));
  }
  const r = await approveCount(db, actor, count.id);
  return { countId: count.id, ...r };
}

/* ───────────── Preparations kept in stock ───────────── */

const BASE_UNIT = { g: "g", ml: "ml", pc: "pc" } as const;

/**
 * Garder une préparation en stock : crée le produit de stock correspondant et le relie à la recette.
 * `batchQuantity` is what one recipe makes, in g / ml / pieces.
 */
export async function keepPreparationInStock(
  db: Database,
  actor: Actor,
  input: { recipeId: string; unit: keyof typeof BASE_UNIT; batchQuantity: number; shelfLifeDays?: number },
) {
  if (!(input.batchQuantity > 0)) throw new StockError("Indiquez combien une recette donne");
  const [recipe] = await db.select().from(s.recipes).where(and(eq(s.recipes.id, input.recipeId), eq(s.recipes.organizationId, actor.organizationId)));
  if (!recipe) throw new StockError("Recette introuvable");
  if (recipe.menuItemId) throw new StockError("Seule une préparation peut être gardée en stock, pas un plat de la carte");
  if (recipe.outputProductId) {
    await db.update(s.recipes).set({ outputQuantity: String(input.batchQuantity), updatedAt: new Date() }).where(eq(s.recipes.id, recipe.id));
    await db.update(s.products).set({ shelfLifeDays: input.shelfLifeDays ?? null, conversionFactor: String(input.batchQuantity), updatedAt: new Date() }).where(eq(s.products.id, recipe.outputProductId));
    return recipe.outputProductId;
  }
  const [unit] = await db.select().from(s.units).where(eq(s.units.code, BASE_UNIT[input.unit])).orderBy(asc(s.units.createdAt));
  if (!unit) throw new StockError("Unité inconnue");
  const [loc] = await db.select().from(s.locations).where(and(eq(s.locations.organizationId, actor.organizationId), eq(s.locations.isActive, true))).orderBy(asc(s.locations.createdAt));
  if (!loc) throw new StockError("Créez d'abord un lieu de stockage");
  return db.transaction(async (tx) => {
    let [cat] = await tx.select().from(s.categories).where(and(eq(s.categories.organizationId, actor.organizationId), eq(s.categories.key, "PREPARATIONS")));
    if (!cat) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.categories).where(eq(s.categories.organizationId, actor.organizationId));
      [cat] = await tx.insert(s.categories).values({ organizationId: actor.organizationId, key: "PREPARATIONS", name: "Préparations maison", sortOrder: n }).returning();
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.products).where(eq(s.products.organizationId, actor.organizationId));
    const [p] = await tx.insert(s.products).values({
      organizationId: actor.organizationId, categoryId: cat.id, name: recipe.name, sku: `PREP-${String(n + 1).padStart(4, "0")}`,
      stockUnitId: unit.id, purchaseUnitLabel: "Recette", conversionFactor: String(input.batchQuantity), defaultLocationId: loc.id,
      trackingMethod: "RECIPE_INGREDIENT", trackExpiry: !!input.shelfLifeDays, shelfLifeDays: input.shelfLifeDays ?? null,
    }).returning();
    await tx.update(s.recipes).set({ outputProductId: p.id, outputQuantity: String(input.batchQuantity), isSubRecipe: true, updatedAt: new Date() }).where(eq(s.recipes.id, recipe.id));
    return p.id;
  });
}

/**
 * Préparer : les ingrédients sortent du stock, la préparation y entre au prix de ses ingrédients.
 * Refused when an ingredient is missing — nothing is written in that case.
 */
export async function produce(db: Database, actor: Actor, input: { recipeId: string; /** Made, in the preparation's stock unit. */ quantity: number; expiryDate?: string; at?: Date }) {
  if (!(input.quantity > 0)) throw new StockError("Indiquez la quantité préparée");
  const [recipe] = await db.select().from(s.recipes).where(and(eq(s.recipes.id, input.recipeId), eq(s.recipes.organizationId, actor.organizationId)));
  if (!recipe?.outputProductId || !(Number(recipe.outputQuantity) > 0)) throw new StockError("Cette préparation n'est pas gardée en stock");
  const b = await loadBook(db, actor.organizationId);
  const def = b.book.get(recipe.id);
  if (!def || def.lines.length === 0) throw new StockError("Ajoutez d'abord les ingrédients de cette préparation");
  const batches = input.quantity / Number(recipe.outputQuantity);
  const needs = expandRecipe(b.book, recipe.id, def.yieldQuantity * batches);
  needs.delete(recipe.outputProductId);
  const prods = await db.execute<{ id: string; name: string; loc: string | null; avg: string; qty: string; shelf: number | null }>(sql`
    SELECT p.id, p.name, p.default_location_id AS loc, p.avg_cost AS avg, p.shelf_life_days AS shelf,
           COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id = p.id), 0) AS qty
    FROM products p WHERE p.organization_id = ${actor.organizationId}`);
  const byId = new Map(prods.rows.map((p) => [p.id, p]));
  const out = byId.get(recipe.outputProductId);
  if (!out?.loc) throw new StockError("La préparation n'a pas d'emplacement de stockage");
  const missing: string[] = [];
  let cost = 0;
  const at = input.at ?? new Date();
  const batchId = crypto.randomUUID();
  const moves: MovementInput[] = [];
  for (const [productId, q] of needs) {
    const p = byId.get(productId);
    if (!p?.loc || !(q > 0)) continue;
    if (Number(p.qty) + 1e-9 < q) missing.push(p.name);
    cost += q * Number(p.avg);
    moves.push({ ...actor, productId, locationId: p.loc, type: "PRODUCTION_CONSUMPTION", quantity: -round4(q), occurredAt: at, reference: `Préparation : ${recipe.name}`, sourceType: "PRODUCTION", sourceId: batchId });
  }
  if (missing.length) throw new StockError(`Stock insuffisant pour : ${missing.join(", ")}. Corrigez le stock ou préparez moins.`);
  if (moves.length === 0) throw new StockError("Ajoutez d'abord les ingrédients de cette préparation");
  moves.push({
    ...actor, productId: out.id, locationId: out.loc, type: "PRODUCTION_OUTPUT", quantity: round4(input.quantity), unitCost: round4(cost / input.quantity),
    occurredAt: at, reference: `Préparation : ${recipe.name}`, sourceType: "PRODUCTION", sourceId: batchId,
  });
  const expiry = input.expiryDate || (out.shelf ? new Date(at.getTime() + out.shelf * 86_400_000).toISOString().slice(0, 10) : undefined);
  await db.transaction(async (tx) => {
    await postMovements(tx, moves);
    if (expiry) await tx.insert(s.stockLots).values({ organizationId: actor.organizationId, productId: out.id, quantity: String(round4(input.quantity)), expiryDate: expiry, receivedAt: at, sourceType: "PRODUCTION", sourceId: batchId });
  });
  return { batchId, cost: round4(cost), unitCost: round4(cost / input.quantity), expiryDate: expiry ?? null };
}

/** Annuler une préparation : les ingrédients reviennent, la préparation ressort. Refusé si elle a déjà été utilisée. */
export async function cancelProduction(db: Database, actor: Actor, batchId: string) {
  const moves = await db.select().from(s.stockMovements)
    .where(and(eq(s.stockMovements.organizationId, actor.organizationId), eq(s.stockMovements.sourceType, "PRODUCTION"), eq(s.stockMovements.sourceId, batchId)));
  const originals = moves.filter((m) => m.type !== "REVERSAL");
  if (originals.length === 0) throw new StockError("Préparation introuvable");
  if (moves.some((m) => m.type === "REVERSAL")) throw new StockError("Cette préparation est déjà annulée");
  const out = originals.find((m) => m.type === "PRODUCTION_OUTPUT");
  if (out) {
    const [bal] = await db.select({ q: sql<string>`COALESCE(SUM(${s.stockBalances.quantity}), 0)` }).from(s.stockBalances).where(eq(s.stockBalances.productId, out.productId));
    if (Number(bal.q) + 1e-9 < Number(out.quantity)) throw new StockError("Impossible d'annuler : une partie de cette préparation a déjà été utilisée.");
  }
  for (const m of originals) await reverseMovement(db, m.id, actor.userId, "Préparation annulée");
  await db.delete(s.stockLots).where(and(eq(s.stockLots.sourceType, "PRODUCTION"), eq(s.stockLots.sourceId, batchId)));
}

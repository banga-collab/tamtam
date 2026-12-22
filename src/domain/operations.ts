import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import * as s from "@/db/schema";
import { costPerPortion, expandRecipe, type RecipeBook } from "./recipes";
import { postMovements, reverseMovement, StockError, type MovementInput } from "./stock";
import type { Actor } from "./stock-ops";
import { purchasePriceToStockCost, purchaseToStock, round4 } from "./units";

/**
 * Business operations that span several tables: deliveries, sales, full
 * inventory counts. Each one writes its documents and its stock movements in
 * a single transaction, so stock and paperwork can never disagree.
 */

/* ───────────── Recipes ───────────── */

export interface LoadedBook {
  book: RecipeBook;
  /** menu item → its recipe and current version */
  byMenuItem: Map<string, { recipeId: string; versionId: string }>;
  unitCosts: Map<string, number>;
}

/** Current version of every recipe of the organization. */
export async function loadBook(db: Database, organizationId: string): Promise<LoadedBook> {
  const recipes = await db.select().from(s.recipes).where(eq(s.recipes.organizationId, organizationId));
  const versionIds = recipes.map((r) => r.currentVersionId).filter((v): v is string => !!v);
  const versions = versionIds.length ? await db.select().from(s.recipeVersions).where(inArray(s.recipeVersions.id, versionIds)) : [];
  const items = versionIds.length ? await db.select().from(s.recipeItems).where(inArray(s.recipeItems.recipeVersionId, versionIds)) : [];
  const book: RecipeBook = new Map();
  const byMenuItem = new Map<string, { recipeId: string; versionId: string }>();
  for (const r of recipes) {
    const v = versions.find((x) => x.id === r.currentVersionId);
    if (!v) continue;
    book.set(r.id, {
      recipeId: r.id, yieldQuantity: Number(v.yieldQuantity), wastePercent: Number(v.wastePercent),
      output: r.outputProductId && Number(r.outputQuantity) > 0 ? { productId: r.outputProductId, quantity: Number(r.outputQuantity) } : undefined,
      lines: items.filter((i) => i.recipeVersionId === v.id).map((i) => ({
        productId: i.productId ?? undefined, subRecipeId: i.subRecipeId ?? undefined, quantity: Number(i.quantity), wastePercent: Number(i.wastePercent),
      })),
    });
    if (r.menuItemId) byMenuItem.set(r.menuItemId, { recipeId: r.id, versionId: v.id });
  }
  const prods = await db.select({ id: s.products.id, c: s.products.avgCost }).from(s.products).where(eq(s.products.organizationId, organizationId));
  return { book, byMenuItem, unitCosts: new Map(prods.map((p) => [p.id, Number(p.c)])) };
}

export function menuItemCost(b: LoadedBook, menuItemId: string): number | null {
  const r = b.byMenuItem.get(menuItemId);
  if (!r) return null;
  try {
    return costPerPortion(b.book, r.recipeId, b.unitCosts);
  } catch {
    return null;
  }
}

/* ───────────── Deliveries ───────────── */

export interface DeliveryLine {
  productId: string;
  /** Received, in purchase units (colis). */
  packs: number;
  pricePerPack: number;
  purchaseOrderItemId?: string;
  orderedPacks?: number;
  /** YYYY-MM-DD. Creates a dated lot for the "use first" list. */
  expiryDate?: string;
  /** Replaces the default "N × colis" remark in the history. */
  note?: string;
}

/**
 * Réception d'une livraison : crée le bon de réception validé et fait monter le stock.
 * Stock only goes up here — a purchase order alone never changes it.
 */
export async function receiveDelivery(
  db: Database,
  actor: Actor,
  input: { supplierId: string; purchaseOrderId?: string; lines: DeliveryLine[]; reference?: string; receivedAt?: Date; /** Paid on the spot. */ paymentMethod?: "CASH" | "CARD" | "TRANSFER" | "CHEQUE" },
) {
  const lines = input.lines.filter((l) => l.packs > 0);
  if (lines.length === 0) throw new StockError("Indiquez au moins une quantité reçue");
  for (const l of lines) if (!(l.pricePerPack >= 0)) throw new StockError("Prix invalide");
  const [supplier] = await db.select().from(s.suppliers).where(and(eq(s.suppliers.id, input.supplierId), eq(s.suppliers.organizationId, actor.organizationId)));
  if (!supplier) throw new StockError("Fournisseur introuvable");
  const prods = await db.select().from(s.products).where(and(eq(s.products.organizationId, actor.organizationId), inArray(s.products.id, lines.map((l) => l.productId))));
  const receivedAt = input.receivedAt ?? new Date();

  return db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.goodsReceipts).where(eq(s.goodsReceipts.organizationId, actor.organizationId));
    const number = input.reference?.trim() || `BR-${String(n + 1).padStart(4, "0")}`;
    const [receipt] = await tx.insert(s.goodsReceipts).values({
      organizationId: actor.organizationId, restaurantId: actor.restaurantId, purchaseOrderId: input.purchaseOrderId, supplierId: supplier.id,
      number, status: "VALIDATED", receivedAt, validatedBy: actor.userId, validatedAt: new Date(),
      paymentMethod: input.paymentMethod, paidAmount: input.paymentMethod ? String(round4(lines.reduce((a, l) => a + l.packs * l.pricePerPack, 0))) : null,
    }).returning();
    const moves: MovementInput[] = [];
    for (const l of lines) {
      const p = prods.find((x) => x.id === l.productId);
      if (!p) throw new StockError("Produit introuvable");
      if (!p.defaultLocationId) throw new StockError(`« ${p.name} » n'a pas d'emplacement de stockage`);
      const factor = Number(p.conversionFactor);
      await tx.insert(s.goodsReceiptItems).values({
        goodsReceiptId: receipt.id, purchaseOrderItemId: l.purchaseOrderItemId, productId: p.id, locationId: p.defaultLocationId,
        orderedQuantity: l.orderedPacks !== undefined ? String(l.orderedPacks) : null, receivedQuantity: String(l.packs), unitPrice: String(l.pricePerPack),
        expiryDate: l.expiryDate || null,
      });
      if (l.expiryDate) {
        await tx.insert(s.stockLots).values({
          organizationId: actor.organizationId, productId: p.id, quantity: String(purchaseToStock(l.packs, factor)), expiryDate: l.expiryDate,
          receivedAt, sourceType: "GOODS_RECEIPT", sourceId: receipt.id,
        });
      }
      moves.push({
        ...actor, productId: p.id, locationId: p.defaultLocationId, type: "PURCHASE_RECEIPT", quantity: purchaseToStock(l.packs, factor),
        unitCost: purchasePriceToStockCost(l.pricePerPack, factor), occurredAt: receivedAt, reference: number,
        notes: l.note ?? `${l.packs} × ${p.purchaseUnitLabel} · ${supplier.name}`, sourceType: "GOODS_RECEIPT", sourceId: receipt.id,
      });
    }
    await postMovements(tx, moves);
    if (input.purchaseOrderId) {
      // Fully received when every ordered line has received at least its ordered quantity.
      const r = await tx.execute<{ missing: number }>(sql`
        SELECT count(*)::int AS missing FROM purchase_order_items i
        WHERE i.purchase_order_id = ${input.purchaseOrderId}
          AND i.quantity > COALESCE((SELECT SUM(g.received_quantity) FROM goods_receipt_items g WHERE g.purchase_order_item_id = i.id), 0)`);
      await tx.update(s.purchaseOrders).set({ status: r.rows[0].missing === 0 ? "RECEIVED" : "PARTIALLY_RECEIVED", updatedAt: new Date() })
        .where(and(eq(s.purchaseOrders.id, input.purchaseOrderId), eq(s.purchaseOrders.organizationId, actor.organizationId)));
    }
    return receipt;
  });
}

/* ───────────── Sales ───────────── */

export interface SaleLine {
  menuItemId: string;
  quantity: number;
  /** Defaults to the menu price. */
  unitPrice?: number;
}

/**
 * Enregistrer une vente : crée le ticket et retire les ingrédients du stock d'après les recettes.
 * A dish without a recipe is sold without touching stock. `externalId` makes imports repeat-safe.
 */
export async function recordSale(
  db: Database,
  actor: Actor,
  input: {
    lines: SaleLine[]; soldAt?: Date; source?: "MANUAL" | "CSV" | "POS"; externalId?: string; reference?: string;
    /** Till details. With `numbered`, the sale gets the next ticket number of its day. */
    paymentMethod?: "CASH" | "CARD"; orderType?: "SUR_PLACE" | "EMPORTER"; tableLabel?: string; cashReceived?: number; numbered?: boolean;
    /** Taken off the whole ticket and spread over its lines, so dish revenue stays equal to the sale total. */
    discount?: { amount: number; label: string };
  },
  loaded?: LoadedBook,
) {
  const lines = input.lines.filter((l) => l.quantity > 0);
  if (lines.length === 0) throw new StockError("Indiquez au moins une vente");
  const source = input.source ?? "MANUAL";
  if (input.externalId) {
    const [dup] = await db.select({ id: s.sales.id }).from(s.sales)
      .where(and(eq(s.sales.organizationId, actor.organizationId), eq(s.sales.source, source), eq(s.sales.externalId, input.externalId)));
    if (dup) return { sale: null, duplicate: true as const };
  }
  const b = loaded ?? (await loadBook(db, actor.organizationId));
  const menu = await db.select().from(s.menuItems).where(and(eq(s.menuItems.organizationId, actor.organizationId), inArray(s.menuItems.id, lines.map((l) => l.menuItemId))));
  const prods = await db.select({ id: s.products.id, loc: s.products.defaultLocationId }).from(s.products).where(eq(s.products.organizationId, actor.organizationId));
  const soldAt = input.soldAt ?? new Date();

  const consumption = new Map<string, number>();
  let total = 0;
  const items = lines.map((l) => {
    const mi = menu.find((m) => m.id === l.menuItemId);
    if (!mi) throw new StockError("Article du menu introuvable");
    const price = l.unitPrice ?? Number(mi.sellingPrice);
    total += price * l.quantity;
    const r = b.byMenuItem.get(mi.id);
    if (r) expandRecipe(b.book, r.recipeId, l.quantity, consumption);
    return { menuItemId: mi.id, recipeVersionId: r?.versionId, quantity: String(l.quantity), unitPrice: String(price), listPrice: null as string | null };
  });
  let discount = 0;
  if (input.discount && input.discount.amount > 0 && total > 0) {
    discount = Math.min(round4(input.discount.amount), total);
    const factor = (total - discount) / total;
    for (const i of items) { i.listPrice = i.unitPrice; i.unitPrice = String(round4(Number(i.unitPrice) * factor)); }
    total -= discount;
  }

  return db.transaction(async (tx) => {
    let ticketNumber: number | null = null;
    if (input.numbered) {
      const dayStart = new Date(soldAt.getFullYear(), soldAt.getMonth(), soldAt.getDate());
      const r = await tx.execute<{ n: number }>(sql`
        SELECT COALESCE(MAX(ticket_number), 0)::int AS n FROM sales
        WHERE organization_id = ${actor.organizationId} AND sold_at >= ${dayStart.toISOString()} AND sold_at < ${new Date(dayStart.getTime() + 864e5).toISOString()}`);
      ticketNumber = r.rows[0].n + 1;
    }
    const [sale] = await tx.insert(s.sales).values({
      organizationId: actor.organizationId, restaurantId: actor.restaurantId, source, externalId: input.externalId, status: "COMPLETED",
      total: String(round4(total)), soldAt, paymentMethod: input.paymentMethod, orderType: input.orderType, tableLabel: input.tableLabel || null,
      cashReceived: input.cashReceived !== undefined ? String(round4(input.cashReceived)) : null, ticketNumber, userId: actor.userId,
      discountAmount: String(round4(discount)), discountLabel: discount > 0 ? input.discount!.label : null,
    }).returning();
    await tx.insert(s.saleItems).values(items.map((i) => ({ ...i, saleId: sale.id })));
    const moves: MovementInput[] = [];
    for (const [productId, q] of consumption) {
      const loc = prods.find((p) => p.id === productId)?.loc;
      if (!loc || !(q > 0)) continue;
      moves.push({
        ...actor, productId, locationId: loc, type: "SALES_CONSUMPTION", quantity: -round4(q), occurredAt: soldAt,
        reference: input.reference ?? "Vente", sourceType: "SALE", sourceId: sale.id,
      });
    }
    if (moves.length) await postMovements(tx, moves);
    return { sale, duplicate: false as const };
  });
}

/** Annuler une vente : le ticket est marqué annulé et les ingrédients reviennent en stock. */
export async function cancelSale(db: Database, actor: Actor, saleId: string) {
  const [sale] = await db.select().from(s.sales).where(and(eq(s.sales.id, saleId), eq(s.sales.organizationId, actor.organizationId)));
  if (!sale) throw new StockError("Vente introuvable");
  if (sale.status !== "COMPLETED") throw new StockError("Cette vente est déjà annulée");
  const moves = await db.select({ id: s.stockMovements.id }).from(s.stockMovements)
    .where(and(eq(s.stockMovements.sourceType, "SALE"), eq(s.stockMovements.sourceId, sale.id), eq(s.stockMovements.type, "SALES_CONSUMPTION")));
  for (const m of moves) await reverseMovement(db, m.id, actor.userId, "Vente annulée");
  await db.update(s.sales).set({ status: "CANCELLED", updatedAt: new Date() }).where(eq(s.sales.id, sale.id));
  return sale;
}

/* ───────────── Full inventory count ───────────── */

/** Start a count sheet: one line per product, with the quantity the software expects. */
export async function startCount(db: Database, actor: Actor, categoryId?: string, productIds?: string[], placeId?: string) {
  if (placeId) {
    const [l] = await db.select({ id: s.locations.id }).from(s.locations).where(and(eq(s.locations.id, placeId), eq(s.locations.organizationId, actor.organizationId), eq(s.locations.isActive, true)));
    if (!l) throw new StockError("Lieu de stockage introuvable");
  }
  // With a place, the expected quantity is what that place holds, not the whole stock.
  const rows = await db.execute<{ id: string; loc: string | null; qty: string }>(sql`
    SELECT p.id, COALESCE(${placeId ?? null}::uuid, p.default_location_id) AS loc,
      COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id = p.id AND (${placeId ?? null}::uuid IS NULL OR b.location_id = ${placeId ?? null}::uuid)), 0) AS qty
    FROM products p
    WHERE p.organization_id = ${actor.organizationId} AND p.is_active
      AND (${categoryId ?? null}::uuid IS NULL OR p.category_id = ${categoryId ?? null}::uuid)`);
  const list = rows.rows.filter((r) => r.loc && (!productIds || productIds.includes(r.id)));
  if (list.length === 0) throw new StockError("Aucun produit à compter");
  return db.transaction(async (tx) => {
    const [count] = await tx.insert(s.inventoryCounts).values({
      organizationId: actor.organizationId, restaurantId: actor.restaurantId, locationId: list[0].loc!, categoryId, oneLocation: !!placeId, startedBy: actor.userId,
    }).returning();
    await tx.insert(s.inventoryCountItems).values(list.map((r) => ({ inventoryCountId: count.id, productId: r.id, expectedQuantity: r.qty })));
    return count;
  });
}

/**
 * Valider un inventaire : pour chaque produit compté, écrit l'écart entre le
 * compté et le stock actuel. Les lignes laissées vides ne changent rien.
 */
export async function approveCount(db: Database, actor: Actor, countId: string) {
  const [count] = await db.select().from(s.inventoryCounts).where(and(eq(s.inventoryCounts.id, countId), eq(s.inventoryCounts.organizationId, actor.organizationId)));
  if (!count) throw new StockError("Inventaire introuvable");
  if (count.status !== "IN_PROGRESS") throw new StockError("Cet inventaire est déjà terminé");
  const items = await db.select().from(s.inventoryCountItems).where(eq(s.inventoryCountItems.inventoryCountId, count.id));
  const counted = items.filter((i) => i.countedQuantity !== null);
  if (counted.length === 0) throw new StockError("Aucune quantité saisie");
  const place = count.oneLocation ? count.locationId : null;
  const current = await db.execute<{ id: string; loc: string; qty: string }>(sql`
    SELECT p.id, COALESCE(${place}::uuid, p.default_location_id) AS loc,
      COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id = p.id AND (${place}::uuid IS NULL OR b.location_id = ${place}::uuid)), 0) AS qty
    FROM products p WHERE p.organization_id = ${actor.organizationId}`);
  const now = new Map(current.rows.map((r) => [r.id, r]));
  const moves: MovementInput[] = [];
  for (const i of counted) {
    const cur = now.get(i.productId);
    if (!cur?.loc) continue;
    const diff = round4(Number(i.countedQuantity) - Number(cur.qty));
    if (diff === 0) continue;
    moves.push({
      ...actor, productId: i.productId, locationId: cur.loc, type: "INVENTORY_ADJUSTMENT", quantity: diff, exact: !!place,
      reference: "Inventaire", notes: i.discrepancyReason ?? undefined, sourceType: "COUNT_SHEET", sourceId: count.id,
    });
  }
  return db.transaction(async (tx) => {
    if (moves.length) await postMovements(tx, moves);
    await tx.update(s.inventoryCounts).set({ status: "APPROVED", approvedBy: actor.userId, approvedAt: new Date(), updatedAt: new Date() }).where(eq(s.inventoryCounts.id, count.id));
    return { adjusted: moves.length, counted: counted.length };
  });
}

/* ───────────── Start with real data ───────────── */

/**
 * Efface toutes les données d'activité de l'organisation (produits, stock,
 * ventes, achats, charges, salaires…) et retire le mode démonstration.
 * Keeps: the organization, restaurant, storage places, product families,
 * units, expense categories, roles and the user who runs it.
 */
export async function clearBusinessData(db: Database, organizationId: string, keepUserId: string) {
  const o = organizationId;
  await db.transaction(async (tx) => {
    const run = (q: ReturnType<typeof sql>) => tx.execute(q);
    await run(sql`DELETE FROM pos_events WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM pos_product_mappings WHERE pos_integration_id IN (SELECT id FROM pos_integrations WHERE organization_id = ${o})`);
    await run(sql`DELETE FROM menu_item_photos WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM customer_orders WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE organization_id = ${o})`);
    await run(sql`DELETE FROM sales WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM waste_records WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM inventory_count_items WHERE inventory_count_id IN (SELECT id FROM inventory_counts WHERE organization_id = ${o})`);
    await run(sql`DELETE FROM inventory_counts WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM alerts WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM goods_receipt_items WHERE goods_receipt_id IN (SELECT id FROM goods_receipts WHERE organization_id = ${o})`);
    await run(sql`DELETE FROM goods_receipts WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM purchase_order_items WHERE purchase_order_id IN (SELECT id FROM purchase_orders WHERE organization_id = ${o})`);
    await run(sql`DELETE FROM purchase_orders WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM recipe_items WHERE recipe_version_id IN (SELECT v.id FROM recipe_versions v JOIN recipes r ON r.id = v.recipe_id WHERE r.organization_id = ${o})`);
    await run(sql`DELETE FROM recipe_versions WHERE recipe_id IN (SELECT id FROM recipes WHERE organization_id = ${o})`);
    await run(sql`DELETE FROM recipes WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM menu_items WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM stock_movements WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM stock_balances WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM product_barcodes WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM stock_lots WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM expenses WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM recurring_expenses WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM salary_advances WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM salary_payments WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM employee_workdays WHERE employee_id IN (SELECT id FROM employees WHERE organization_id = ${o})`);
    await run(sql`DELETE FROM employees WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM products WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM suppliers WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM audit_logs WHERE organization_id = ${o}`);
    await run(sql`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE organization_id = ${o} AND id <> ${keepUserId})`);
    await run(sql`DELETE FROM users WHERE organization_id = ${o} AND id <> ${keepUserId}`);
    await tx.update(s.organizations).set({ isDemo: false, updatedAt: new Date() }).where(eq(s.organizations.id, o));
    await tx.insert(s.auditLogs).values({ organizationId: o, userId: keepUserId, action: "organization.start_real", entityType: "organization", entityId: o });
  });
}

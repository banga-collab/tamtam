import { and, eq, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { stockBalances, stockMovements } from "@/db/schema";

/**
 * Stock ledger service — the ONLY place that writes stock.
 *
 * Every call runs in one DB transaction:
 *   1. lock the product row,
 *   2. for incoming valued stock, recompute the weighted average cost,
 *   3. append an immutable movement,
 *   4. update the stock_balances projection.
 * Corrections never edit a movement: they append a compensating REVERSAL.
 */

export type MovementType = (typeof stockMovements.$inferInsert)["type"];

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Tx;

const INBOUND_VALUED: MovementType[] = ["OPENING_BALANCE", "PURCHASE_RECEIPT", "CUSTOMER_RETURN", "PRODUCTION_OUTPUT"];
const OUTBOUND: MovementType[] = [
  "SALES_CONSUMPTION",
  "MANUAL_CONSUMPTION",
  "WASTE",
  "BREAKAGE",
  "PRODUCTION_CONSUMPTION",
];

export interface MovementInput {
  organizationId: string;
  restaurantId: string;
  locationId: string;
  productId: string;
  type: MovementType;
  /** Signed quantity in stock units. Outbound types must be negative. */
  quantity: number;
  /** Cost per stock unit — required for purchases & opening balances. */
  unitCost?: number;
  occurredAt?: Date;
  reference?: string;
  userId?: string;
  notes?: string;
  sourceType?: string;
  sourceId?: string;
  /** Take the quantity from this place only. By default a way out follows the stock to the other places. */
  exact?: boolean;
}

export class StockError extends Error {}

export function validateMovement(m: MovementInput): void {
  if (!Number.isFinite(m.quantity) || m.quantity === 0) {
    throw new StockError("La quantité doit être un nombre non nul");
  }
  if (OUTBOUND.includes(m.type) && m.quantity > 0) {
    throw new StockError(`Un mouvement ${m.type} doit être une sortie (quantité négative)`);
  }
  if (INBOUND_VALUED.includes(m.type)) {
    if (m.quantity < 0) throw new StockError(`Un mouvement ${m.type} doit être une entrée`);
    if (m.type !== "CUSTOMER_RETURN" && !(m.unitCost !== undefined && m.unitCost >= 0)) {
      throw new StockError("Le coût unitaire est obligatoire pour une entrée valorisée");
    }
  }
}

async function applyOne(tx: Tx, m: MovementInput) {
  validateMovement(m);

  // 1. Lock product and read current totals.
  const locked = await tx.execute<{ avg_cost: string; total_qty: string }>(sql`
    SELECT p.avg_cost,
           COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id = p.id), 0) AS total_qty
    FROM products p
    WHERE p.id = ${m.productId} AND p.organization_id = ${m.organizationId}
    FOR UPDATE`);
  const row = locked.rows[0];
  if (!row) throw new StockError("Produit introuvable");

  // 2. Valuation. Incoming valued stock updates the weighted average cost
  //    (computed in Postgres, NUMERIC precision). Everything else moves at avg cost.
  let unitCost: string = row.avg_cost;
  if (INBOUND_VALUED.includes(m.type) && m.unitCost !== undefined) {
    unitCost = String(m.unitCost);
    await tx.execute(sql`
      UPDATE products SET
        avg_cost = CASE
          WHEN ${row.total_qty}::numeric <= 0 THEN ${unitCost}::numeric
          ELSE ROUND((${row.total_qty}::numeric * avg_cost + ${m.quantity}::numeric * ${unitCost}::numeric)
                     / (${row.total_qty}::numeric + ${m.quantity}::numeric), 4)
        END,
        updated_at = now()
      WHERE id = ${m.productId}`);
  }

  // 3. Append the immutable movement.
  const [movement] = await tx
    .insert(stockMovements)
    .values({
      organizationId: m.organizationId,
      restaurantId: m.restaurantId,
      locationId: m.locationId,
      productId: m.productId,
      type: m.type,
      quantity: String(m.quantity),
      unitCost,
      totalCost: sql`ROUND(${m.quantity}::numeric * ${unitCost}::numeric, 4)` as unknown as string,
      occurredAt: m.occurredAt ?? new Date(),
      reference: m.reference,
      userId: m.userId,
      notes: m.notes,
      sourceType: m.sourceType,
      sourceId: m.sourceId,
    })
    .returning();

  // 4. Update the balance projection.
  await tx
    .insert(stockBalances)
    .values({
      productId: m.productId,
      locationId: m.locationId,
      organizationId: m.organizationId,
      quantity: String(m.quantity),
    })
    .onConflictDoUpdate({
      target: [stockBalances.productId, stockBalances.locationId],
      set: {
        quantity: sql`${stockBalances.quantity} + ${m.quantity}::numeric`,
        updatedAt: sql`now()`,
      },
    });

  return movement;
}

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/**
 * A way out (sale, loss, use, count correction) takes from its own place first,
 * then from the places that still hold stock. No place goes below zero while
 * stock remains elsewhere. Transfers, reversals and `exact` movements are left alone.
 */
async function applyFollowingStock(tx: Tx, m: MovementInput) {
  if (!(m.quantity < 0) || m.exact || m.type === "STOCK_TRANSFER" || m.type === "REVERSAL") return applyOne(tx, m);
  await tx.execute(sql`SELECT id FROM products WHERE id = ${m.productId} FOR UPDATE`);
  const bal = await tx.select({ loc: stockBalances.locationId, q: stockBalances.quantity }).from(stockBalances).where(eq(stockBalances.productId, m.productId));
  const here = Math.max(0, Number(bal.find((b) => b.loc === m.locationId)?.q ?? 0));
  let need = -m.quantity;
  const first = Math.min(need, here);
  need = round4(need - first);
  const parts: { loc: string; q: number }[] = [];
  for (const b of bal.filter((x) => x.loc !== m.locationId && Number(x.q) > 0).sort((a, z) => Number(z.q) - Number(a.q))) {
    if (!(need > 0)) break;
    const take = Math.min(need, Number(b.q));
    parts.push({ loc: b.loc, q: round4(take) });
    need = round4(need - take);
  }
  // What no place can cover stays on the movement's own place (the stock is short).
  const own = round4(first + need);
  const occurredAt = m.occurredAt ?? new Date();
  let head = own > 0 || parts.length === 0 ? await applyOne(tx, { ...m, quantity: -own || m.quantity, occurredAt }) : null;
  for (const p of parts) {
    const row = await applyOne(tx, { ...m, locationId: p.loc, quantity: -p.q, occurredAt });
    head ??= row;
  }
  return head!;
}

/** Post one or many movements atomically. All succeed or none do. */
export async function postMovements(db: Executor, inputs: MovementInput[]) {
  return db.transaction(async (tx) => {
    const out = [];
    for (const m of inputs) out.push(await applyFollowingStock(tx as Tx, m));
    return out;
  });
}

/** Cancel a movement by appending its exact opposite. Never deletes history. */
export async function reverseMovement(db: Database, movementId: string, userId?: string, notes?: string) {
  return db.transaction(async (tx) => {
    const [original] = await tx.select().from(stockMovements).where(eq(stockMovements.id, movementId));
    if (!original) throw new StockError("Mouvement introuvable");
    const [already] = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(eq(stockMovements.reversesMovementId, movementId));
    if (already) throw new StockError("Ce mouvement a déjà été annulé");

    const [rev] = await tx
      .insert(stockMovements)
      .values({
        organizationId: original.organizationId,
        restaurantId: original.restaurantId,
        locationId: original.locationId,
        productId: original.productId,
        type: "REVERSAL",
        quantity: sql`-${original.quantity}::numeric` as unknown as string,
        unitCost: original.unitCost,
        totalCost: sql`-${original.totalCost}::numeric` as unknown as string,
        occurredAt: new Date(),
        reference: original.reference,
        userId,
        notes: notes ?? `Annulation du mouvement ${original.id}`,
        sourceType: original.sourceType,
        sourceId: original.sourceId,
        reversesMovementId: original.id,
      })
      .returning();

    await tx
      .update(stockBalances)
      .set({ quantity: sql`${stockBalances.quantity} - ${original.quantity}::numeric`, updatedAt: sql`now()` })
      .where(and(eq(stockBalances.productId, original.productId), eq(stockBalances.locationId, original.locationId)));

    return rev;
  });
}

/** Rebuild a balance from the ledger — used to audit the projection. */
export async function ledgerQuantity(db: Executor, productId: string): Promise<number> {
  const r = await db
    .select({ q: sql<string>`COALESCE(SUM(${stockMovements.quantity}), 0)` })
    .from(stockMovements)
    .where(eq(stockMovements.productId, productId));
  return Number(r[0].q);
}

export async function balanceQuantity(db: Executor, productId: string): Promise<number> {
  const r = await db
    .select({ q: sql<string>`COALESCE(SUM(${stockBalances.quantity}), 0)` })
    .from(stockBalances)
    .where(eq(stockBalances.productId, productId));
  return Number(r[0].q);
}

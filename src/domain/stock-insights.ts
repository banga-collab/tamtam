import { eq, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import * as s from "@/db/schema";
import { loadBook } from "./operations";
import { expandRecipe, grossMarginPercent } from "./recipes";

/** Read-only answers built from the stock ledger: gaps, what to order, what to use first, price changes. */

const num = (v: unknown) => Number(v ?? 0);
const USED = sql`('SALES_CONSUMPTION','MANUAL_CONSUMPTION','PRODUCTION_CONSUMPTION')`;
const NOT_CANCELLED = sql`m.type <> 'REVERSAL' AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id)`;

/* ───────────── Gap report ───────────── */

export interface GapRow {
  productId: string;
  name: string;
  unit: string;
  /** Counted minus expected, summed over the period. Negative = missing. */
  gapQty: number;
  /** Same, in money. Negative = money lost. */
  gapValue: number;
  /** What sales, preparations and the kitchen officially used. */
  usedQty: number;
  /** Missing as a share of what was used (null when nothing was used). */
  gapPct: number | null;
  /** Declared losses and breakage, in money. */
  lossValue: number;
  /** How many months in a row, this one included, the product came up short. */
  monthsShort: number;
}

/**
 * Écarts : ce que les comptages ont trouvé en moins (ou en plus) par rapport
 * à ce que le logiciel attendait. `from` should be the first day of a month
 * for the "months in a row" figure to mean something.
 */
export async function gapReport(db: Database, orgId: string, from: Date, to: Date) {
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT p.id, p.name, u.code AS unit,
      COALESCE(SUM(m.quantity) FILTER (WHERE m.type = 'INVENTORY_ADJUSTMENT'), 0) AS gap_qty,
      COALESCE(SUM(m.total_cost) FILTER (WHERE m.type = 'INVENTORY_ADJUSTMENT'), 0) AS gap_value,
      COALESCE(-SUM(m.quantity) FILTER (WHERE m.type IN ${USED}), 0) AS used_qty,
      COALESCE(-SUM(m.total_cost) FILTER (WHERE m.type IN ('WASTE','BREAKAGE')), 0) AS loss_value,
      count(*) FILTER (WHERE m.type = 'INVENTORY_ADJUSTMENT') AS fixes
    FROM stock_movements m JOIN products p ON p.id = m.product_id JOIN units u ON u.id = p.stock_unit_id
    WHERE m.organization_id = ${orgId} AND m.occurred_at >= ${from.toISOString()} AND m.occurred_at < ${to.toISOString()} AND ${NOT_CANCELLED}
    GROUP BY p.id, p.name, u.code`);
  // Earlier months, to spot a product that is short again and again.
  const back = new Date(from.getFullYear(), from.getMonth() - 3, 1);
  const h = await db.execute<{ id: string; ym: string; v: string }>(sql`
    SELECT m.product_id AS id, to_char(m.occurred_at, 'YYYY-MM') AS ym, SUM(m.total_cost) AS v
    FROM stock_movements m
    WHERE m.organization_id = ${orgId} AND m.type = 'INVENTORY_ADJUSTMENT' AND m.occurred_at >= ${back.toISOString()} AND m.occurred_at < ${from.toISOString()} AND ${NOT_CANCELLED}
    GROUP BY 1, 2`);
  const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const short = new Set(h.rows.filter((x) => num(x.v) < 0).map((x) => `${x.id}|${x.ym}`));
  const rows: GapRow[] = r.rows.filter((x) => num(x.fixes) > 0 && num(x.gap_qty) !== 0).map((x) => {
    const gapQty = num(x.gap_qty), usedQty = num(x.used_qty);
    let monthsShort = 0;
    if (gapQty < 0) {
      monthsShort = 1;
      for (let i = 1; i <= 3; i++) {
        if (!short.has(`${x.id}|${ym(new Date(from.getFullYear(), from.getMonth() - i, 1))}`)) break;
        monthsShort++;
      }
    }
    return { productId: x.id!, name: x.name!, unit: x.unit!, gapQty, gapValue: num(x.gap_value), usedQty, gapPct: usedQty > 0 ? (gapQty / usedQty) * 100 : null, lossValue: num(x.loss_value), monthsShort };
  }).sort((a, b) => a.gapValue - b.gapValue);
  const counted = await db.execute<{ n: number }>(sql`
    SELECT count(DISTINCT i.product_id)::int AS n FROM inventory_count_items i JOIN inventory_counts c ON c.id = i.inventory_count_id
    WHERE c.organization_id = ${orgId} AND c.status = 'APPROVED' AND i.counted_quantity IS NOT NULL
      AND c.approved_at >= ${from.toISOString()} AND c.approved_at < ${to.toISOString()}`);
  return {
    rows,
    missing: rows.filter((x) => x.gapValue < 0).reduce((a, x) => a - x.gapValue, 0),
    surplus: rows.filter((x) => x.gapValue > 0).reduce((a, x) => a + x.gapValue, 0),
    declaredLoss: r.rows.reduce((a, x) => a + num(x.loss_value), 0),
    productsCounted: counted.rows[0].n,
  };
}

/* ───────────── What to order ───────────── */

export interface OrderSuggestion {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  avgDaily: number;
  daysLeft: number | null;
  supplierId: string | null;
  supplier: string | null;
  leadDays: number;
  packs: number;
  purchaseUnit: string;
  factor: number;
  reason: "out" | "low" | "soon";
}

/** Days of stock the order should cover, on top of the delivery delay. */
export const COVER_DAYS = 7;

/**
 * À commander, d'après la consommation réelle des 14 derniers jours :
 * a product is listed when it is under its minimum, or will run out before a
 * delivery could arrive (delay + 2 days of safety).
 */
export async function orderSuggestions(db: Database, orgId: string, now = new Date()): Promise<OrderSuggestion[]> {
  const since = new Date(now.getTime() - 14 * 86_400_000);
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT p.id, p.name, u.code AS unit, COALESCE(b.qty, 0) AS qty, p.min_stock AS min, p.conversion_factor AS factor, p.purchase_unit_label AS buy,
           sp.id AS supplier_id, sp.name AS supplier, COALESCE(sp.lead_time_days, 2) AS lead,
           COALESCE((SELECT -SUM(m.quantity) FROM stock_movements m
                     WHERE m.product_id = p.id AND m.type IN ${USED} AND m.occurred_at >= ${since.toISOString()} AND m.occurred_at <= ${now.toISOString()} AND ${NOT_CANCELLED}), 0) AS used14
    FROM products p JOIN units u ON u.id = p.stock_unit_id
    LEFT JOIN suppliers sp ON sp.id = p.preferred_supplier_id
    LEFT JOIN (SELECT product_id, SUM(quantity) AS qty FROM stock_balances GROUP BY product_id) b ON b.product_id = p.id
    WHERE p.organization_id = ${orgId} AND p.is_active AND p.tracking_method <> 'REUSABLE_ASSET'
      AND NOT EXISTS (SELECT 1 FROM recipes rc WHERE rc.output_product_id = p.id)`);
  const out: OrderSuggestion[] = [];
  for (const p of r.rows) {
    const q = num(p.qty), min = num(p.min), lead = num(p.lead), factor = num(p.factor);
    const avgDaily = num(p.used14) / 14;
    const daysLeft = avgDaily > 0 ? Math.max(0, q) / avgDaily : null;
    const reason: OrderSuggestion["reason"] | null = q <= 0 ? "out" : q <= min ? "low" : daysLeft !== null && daysLeft <= lead + 2 ? "soon" : null;
    if (!reason || !(factor > 0)) continue;
    const target = Math.max(avgDaily * (lead + COVER_DAYS), min * 2);
    out.push({
      productId: p.id!, name: p.name!, unit: p.unit!, quantity: q, avgDaily, daysLeft, supplierId: p.supplier_id, supplier: p.supplier, leadDays: lead,
      packs: Math.max(1, Math.ceil((target - Math.max(0, q)) / factor)), purchaseUnit: p.buy!, factor, reason,
    });
  }
  const order = { out: 0, low: 1, soon: 2 };
  return out.sort((a, b) => order[a.reason] - order[b.reason] || (a.daysLeft ?? 99) - (b.daysLeft ?? 99));
}

/* ───────────── Use first ───────────── */

export interface LotRow {
  lotId: string;
  productId: string;
  name: string;
  unit: string;
  /** Estimated quantity of this lot still on the shelf. */
  remaining: number;
  expiryDate: string;
  /** Negative when the date is passed. */
  daysLeft: number;
  value: number;
}

/**
 * À utiliser en premier. The stock is assumed to be used oldest first, so
 * what is on the shelf today is the most recent lots: the current quantity is
 * spread over the lots from newest to oldest.
 */
export async function expiringLots(db: Database, orgId: string, today = new Date()): Promise<LotRow[]> {
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT l.id, l.product_id, l.quantity, l.expiry_date, p.name, u.code AS unit, p.avg_cost,
           COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id = p.id), 0) AS stock
    FROM stock_lots l JOIN products p ON p.id = l.product_id JOIN units u ON u.id = p.stock_unit_id
    WHERE l.organization_id = ${orgId} AND p.is_active
    ORDER BY l.product_id, l.received_at DESC, l.created_at DESC`);
  const day0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const left = new Map<string, number>();
  const out: LotRow[] = [];
  for (const l of r.rows) {
    const id = l.product_id!;
    if (!left.has(id)) left.set(id, Math.max(0, num(l.stock)));
    const remaining = Math.min(num(l.quantity), left.get(id)!);
    left.set(id, left.get(id)! - remaining);
    if (remaining <= 0) continue;
    const [y, m, d] = String(l.expiry_date).slice(0, 10).split("-").map(Number);
    out.push({
      lotId: l.id!, productId: id, name: l.name!, unit: l.unit!, remaining, expiryDate: String(l.expiry_date).slice(0, 10),
      daysLeft: Math.round((Date.UTC(y, m - 1, d) - day0) / 86_400_000), value: remaining * num(l.avg_cost),
    });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/* ───────────── Price changes ───────────── */

export interface PriceChange {
  productId: string;
  name: string;
  unit: string;
  /** Cost per stock unit, before and now. */
  oldCost: number;
  newCost: number;
  changePct: number;
  at: Date;
  factor: number;
  purchaseUnit: string;
  dishes: { name: string; price: number; extraPerPortion: number; margin: number }[];
}

/** Prix d'achat qui ont bougé d'au moins `minPct` % entre les deux derniers achats, et les plats touchés. */
export async function priceChanges(db: Database, orgId: string, sinceDays = 45, minPct = 3, now = new Date()): Promise<PriceChange[]> {
  const r = await db.execute<Record<string, string | null>>(sql`
    WITH buys AS (
      SELECT m.product_id, m.unit_cost, m.occurred_at, row_number() OVER (PARTITION BY m.product_id ORDER BY m.occurred_at DESC, m.created_at DESC) AS rn
      FROM stock_movements m WHERE m.organization_id = ${orgId} AND m.type = 'PURCHASE_RECEIPT' AND m.unit_cost > 0 AND ${NOT_CANCELLED}
    )
    SELECT p.id, p.name, u.code AS unit, p.conversion_factor AS factor, p.purchase_unit_label AS buy, a.unit_cost AS new_cost, a.occurred_at, b.unit_cost AS old_cost
    FROM buys a JOIN buys b ON b.product_id = a.product_id AND b.rn = 2
    JOIN products p ON p.id = a.product_id JOIN units u ON u.id = p.stock_unit_id
    WHERE a.rn = 1 AND p.is_active`);
  const since = now.getTime() - sinceDays * 86_400_000;
  const changed = r.rows.filter((x) => new Date(x.occurred_at!).getTime() >= since && Math.abs(num(x.new_cost) / num(x.old_cost) - 1) * 100 >= minPct);
  if (changed.length === 0) return [];
  const b = await loadBook(db, orgId);
  const menu = await db.select().from(s.menuItems).where(eq(s.menuItems.organizationId, orgId));
  const usage = menu.filter((m) => m.isActive).map((m) => {
    const rec = b.byMenuItem.get(m.id);
    let per = new Map<string, number>();
    let cost = 0;
    try {
      if (rec) {
        per = expandRecipe(b.book, rec.recipeId, 1, new Map(), [], () => false);
        for (const [id, q] of per) cost += q * (b.unitCosts.get(id) ?? 0);
      }
    } catch { per = new Map(); }
    return { name: m.name, price: Number(m.sellingPrice), per, cost };
  });
  return changed.map((x) => {
    const oldCost = num(x.old_cost), newCost = num(x.new_cost);
    return {
      productId: x.id!, name: x.name!, unit: x.unit!, oldCost, newCost, changePct: (newCost / oldCost - 1) * 100, at: new Date(x.occurred_at!),
      factor: num(x.factor), purchaseUnit: x.buy!,
      dishes: usage.filter((d) => (d.per.get(x.id!) ?? 0) > 0)
        .map((d) => ({ name: d.name, price: d.price, extraPerPortion: d.per.get(x.id!)! * (newCost - oldCost), margin: grossMarginPercent(d.price, d.cost) }))
        .sort((a, c) => a.margin - c.margin),
    };
  }).sort((a, c) => Math.abs(c.changePct) - Math.abs(a.changePct));
}

import "server-only";
import { sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { listMenu } from "./menu";

const num = (v: unknown) => Number(v ?? 0);

export interface DishRow { name: string; category: string; qty: number; revenue: number; cost: number | null; profit: number | null; margin: number | null }

/** Dishes sold in the period, with profit at today's recipe cost. */
export async function dishReport(db: Database, orgId: string, from: Date, to: Date): Promise<DishRow[]> {
  const menu = await listMenu(db, orgId);
  const r = await db.execute<{ id: string; qty: string; revenue: string }>(sql`
    SELECT si.menu_item_id AS id, SUM(si.quantity) AS qty, SUM(si.quantity * si.unit_price) AS revenue
    FROM sale_items si JOIN sales s ON s.id = si.sale_id
    WHERE s.organization_id = ${orgId} AND s.status = 'COMPLETED' AND s.sold_at >= ${from.toISOString()} AND s.sold_at < ${to.toISOString()}
    GROUP BY 1`);
  return r.rows.map((x) => {
    const m = menu.find((i) => i.menuItemId === x.id);
    const qty = num(x.qty), revenue = num(x.revenue);
    const cost = m?.cost != null ? m.cost * qty : null;
    return { name: m?.name ?? "Article supprimé", category: m?.category ?? "—", qty, revenue, cost, profit: cost === null ? null : revenue - cost, margin: cost === null || revenue <= 0 ? null : ((revenue - cost) / revenue) * 100 };
  }).sort((a, b) => b.revenue - a.revenue);
}

/** Everything that entered the stock in the period, by supplier. */
export async function purchaseReport(db: Database, orgId: string, from: Date, to: Date) {
  const r = await db.execute<{ supplier: string | null; total: string; deliveries: string }>(sql`
    SELECT COALESCE(s.name, sp.name) AS supplier, SUM(m.total_cost) AS total, count(DISTINCT COALESCE(m.source_id::text, m.id::text)) AS deliveries
    FROM stock_movements m
    JOIN products p ON p.id = m.product_id
    LEFT JOIN goods_receipts g ON m.source_type = 'GOODS_RECEIPT' AND g.id = m.source_id
    LEFT JOIN suppliers s ON s.id = g.supplier_id
    LEFT JOIN suppliers sp ON sp.id = p.preferred_supplier_id
    WHERE m.organization_id = ${orgId} AND m.type = 'PURCHASE_RECEIPT' AND m.occurred_at >= ${from.toISOString()} AND m.occurred_at < ${to.toISOString()}
      AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id)
    GROUP BY 1 ORDER BY 2 DESC`);
  return r.rows.map((x) => ({ supplier: x.supplier ?? "Sans fournisseur", total: num(x.total), deliveries: num(x.deliveries) }));
}

export async function lossReport(db: Database, orgId: string, from: Date, to: Date) {
  const r = await db.execute<{ name: string; reason: string; qty: string; unit: string; loss: string }>(sql`
    SELECT p.name, w.reason, SUM(w.quantity) AS qty, u.code AS unit, SUM(w.estimated_loss) AS loss
    FROM waste_records w JOIN products p ON p.id = w.product_id JOIN units u ON u.id = p.stock_unit_id
    WHERE w.organization_id = ${orgId} AND w.occurred_at >= ${from.toISOString()} AND w.occurred_at < ${to.toISOString()}
    GROUP BY 1, 2, 4 ORDER BY 5 DESC`);
  return r.rows.map((x) => ({ name: x.name, reason: x.reason, qty: num(x.qty), unit: x.unit, loss: num(x.loss) }));
}

/** CSV that opens directly in Excel (French settings): UTF-8 with BOM, ";" separator, decimal comma. */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v === null) return "";
    if (typeof v === "number") return String(Math.round(v * 100) / 100).replace(".", ",");
    // A leading = + - @ would be read as a formula by Excel.
    const s = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

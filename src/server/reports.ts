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

/** Charges dated in the period, by category. A monthly charge counts on its own date. */
export async function chargeReport(db: Database, orgId: string, d1: string, d2: string) {
  const r = await db.execute<{ name: string; kind: string; total: string; lines: number }>(sql`
    SELECT c.name, c.kind, SUM(e.amount) AS total, count(*)::int AS lines
    FROM expenses e JOIN expense_categories c ON c.id = e.category_id
    WHERE e.organization_id = ${orgId} AND e.expense_date BETWEEN ${d1} AND ${d2}
    GROUP BY 1, 2 ORDER BY 3 DESC`);
  return r.rows.map((x) => ({ category: x.name, fixed: x.kind === "FIXED", total: num(x.total), lines: x.lines }));
}

/** Every charge of the period, one line each: for the Excel file. */
export async function chargeLines(db: Database, orgId: string, d1: string, d2: string) {
  const r = await db.execute<{ day: string; label: string; category: string; kind: string; amount: string; pay: string }>(sql`
    SELECT e.expense_date::text AS day, e.label, c.name AS category, c.kind, e.amount, e.payment_method::text AS pay
    FROM expenses e JOIN expense_categories c ON c.id = e.category_id
    WHERE e.organization_id = ${orgId} AND e.expense_date BETWEEN ${d1} AND ${d2}
    ORDER BY 1, 2`);
  return r.rows.map((x) => ({ day: x.day, label: x.label, category: x.category, fixed: x.kind === "FIXED", amount: num(x.amount), pay: x.pay }));
}

/**
 * What the staff cost over the period: the monthly base pay for the days each person was
 * employed, plus the days worked by extras. Same rule as the daily result.
 */
export async function salaryReport(db: Database, orgId: string, from: Date, to: Date) {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const staff = await db.execute<{ id: string; name: string; position: string; pay: string; base: string; hire: string; end: string | null }>(sql`
    SELECT id, full_name AS name, position, pay_type::text AS pay, base_salary AS base, hire_date::text AS hire, end_date::text AS end
    FROM employees WHERE organization_id = ${orgId}`);
  const last = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 1);
  const extras = await db.execute<{ id: string; v: string; days: number }>(sql`
    SELECT w.employee_id AS id, SUM(w.amount) AS v, count(*)::int AS days FROM employee_workdays w
    JOIN employees e ON e.id = w.employee_id
    WHERE e.organization_id = ${orgId} AND w.work_date BETWEEN ${iso(from)} AND ${iso(last)}
    GROUP BY 1`);
  const ex = new Map(extras.rows.map((x) => [x.id, x]));
  return staff.rows.map((e) => {
    let cost = 0, days = 0;
    if (e.pay === "MONTHLY") {
      for (const d = new Date(from); d < to; d.setDate(d.getDate() + 1)) {
        const day = iso(d);
        if (e.hire <= day && (!e.end || e.end >= day)) { cost += num(e.base) / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); days++; }
      }
    }
    const x = ex.get(e.id);
    if (x) { cost += num(x.v); if (e.pay !== "MONTHLY") days = x.days; }
    return { name: e.name, position: e.position, monthly: e.pay === "MONTHLY", base: num(e.base), days, cost };
  }).filter((e) => e.cost > 0).sort((a, b) => b.cost - a.cost);
}

/** Every ticket of the period, one line each: for the Excel file. */
export async function saleLines(db: Database, orgId: string, from: Date, to: Date) {
  const r = await db.execute<{ at: string; no: number | null; type: string | null; pay: string | null; discount: string; total: string; items: number }>(sql`
    SELECT to_char(s.sold_at AT TIME ZONE 'Africa/Casablanca', 'YYYY-MM-DD HH24:MI') AS at, s.ticket_number AS no, s.order_type AS type,
      s.payment_method AS pay, s.discount_amount AS discount, s.total,
      (SELECT COALESCE(SUM(quantity), 0)::int FROM sale_items WHERE sale_id = s.id) AS items
    FROM sales s
    WHERE s.organization_id = ${orgId} AND s.status = 'COMPLETED' AND s.sold_at >= ${from.toISOString()} AND s.sold_at < ${to.toISOString()}
    ORDER BY s.sold_at`);
  return r.rows.map((x) => ({ at: x.at, no: x.no, type: x.type, pay: x.pay, discount: num(x.discount), total: num(x.total), items: x.items }));
}

/** Keeps the dishes of one family and / or whose name contains the words typed. */
export function filterDishes(rows: DishRow[], cat?: string, q?: string): DishRow[] {
  const words = (q ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter(Boolean);
  return rows.filter((d) => {
    if (cat && d.category !== cat) return false;
    const name = d.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return words.every((w) => name.includes(w));
  });
}

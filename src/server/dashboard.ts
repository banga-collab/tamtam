import "server-only";
import { sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { isoDate } from "@/lib/format";
import { daysInMonthOf, eachDay, type DateRange } from "./ranges";

/**
 * All dashboard figures come from the database:
 *  - sales            → sales (COMPLETED)
 *  - food cost/waste  → stock_movements valued at weighted average cost
 *  - charges          → expenses (MONTHLY ones spread over the days of their month)
 *  - salaries         → employees (monthly salary spread per day) + extras' worked days
 */

const TZ = "Africa/Casablanca";
const num = (v: unknown) => Number(v ?? 0);

export interface DayFinance {
  day: string;
  sales: number;
  material: number;
  waste: number;
  charges: number;
  salaries: number;
  result: number;
}

export async function dailyFinance(db: Database, orgId: string, from: Date, to: Date): Promise<DayFinance[]> {
  const days = eachDay(from, to);
  const map = new Map<string, DayFinance>(
    days.map((d) => [d, { day: d, sales: 0, material: 0, waste: 0, charges: 0, salaries: 0, result: 0 }]),
  );
  const firstDay = days[0];
  const lastDay = days[days.length - 1];

  const sales = await db.execute<{ d: string; v: string }>(sql`
    SELECT to_char(sold_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS d, SUM(total) AS v
    FROM sales WHERE organization_id = ${orgId} AND status = 'COMPLETED'
      AND sold_at >= ${from.toISOString()} AND sold_at < ${to.toISOString()}
    GROUP BY 1`);
  for (const r of sales.rows) if (map.has(r.d)) map.get(r.d)!.sales = num(r.v);

  const mov = await db.execute<{ d: string; material: string; waste: string }>(sql`
    SELECT to_char(occurred_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS d,
      -SUM(total_cost) FILTER (WHERE type IN ('SALES_CONSUMPTION','MANUAL_CONSUMPTION')) AS material,
      -SUM(total_cost) FILTER (WHERE type IN ('WASTE','BREAKAGE')) AS waste
    FROM stock_movements m WHERE organization_id = ${orgId}
      AND occurred_at >= ${from.toISOString()} AND occurred_at < ${to.toISOString()}
      -- an entry that was cancelled no longer counts
      AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id)
    GROUP BY 1`);
  for (const r of mov.rows) if (map.has(r.d)) Object.assign(map.get(r.d)!, { material: num(r.material), waste: num(r.waste) });

  // One-off / daily charges on their date
  const oneOff = await db.execute<{ d: string; v: string }>(sql`
    SELECT expense_date::text AS d, SUM(amount) AS v FROM expenses
    WHERE organization_id = ${orgId} AND frequency <> 'MONTHLY'
      AND expense_date BETWEEN ${firstDay} AND ${lastDay}
    GROUP BY 1`);
  for (const r of oneOff.rows) if (map.has(r.d)) map.get(r.d)!.charges += num(r.v);

  // Monthly charges: spread across every day of their month
  const monthly = await db.execute<{ m: string; v: string }>(sql`
    SELECT to_char(date_trunc('month', expense_date), 'YYYY-MM-DD') AS m, SUM(amount) AS v FROM expenses
    WHERE organization_id = ${orgId} AND frequency = 'MONTHLY'
      AND date_trunc('month', expense_date) BETWEEN date_trunc('month', ${firstDay}::date) AND date_trunc('month', ${lastDay}::date)
    GROUP BY 1`);
  const monthlyByMonth = new Map(monthly.rows.map((r) => [r.m.slice(0, 7), num(r.v)]));

  // Monthly salaries of employees active on the day + extras' days
  const staff = await db.execute<{ base: string; hire: string; end: string | null }>(sql`
    SELECT base_salary AS base, hire_date::text AS hire, end_date::text AS end FROM employees
    WHERE organization_id = ${orgId} AND pay_type = 'MONTHLY'`);
  const extras = await db.execute<{ d: string; v: string }>(sql`
    SELECT w.work_date::text AS d, SUM(w.amount) AS v FROM employee_workdays w
    JOIN employees e ON e.id = w.employee_id
    WHERE e.organization_id = ${orgId} AND w.work_date BETWEEN ${firstDay} AND ${lastDay}
    GROUP BY 1`);
  const extrasByDay = new Map(extras.rows.map((r) => [r.d, num(r.v)]));

  for (const f of map.values()) {
    const dim = daysInMonthOf(f.day);
    f.charges += (monthlyByMonth.get(f.day.slice(0, 7)) ?? 0) / dim;
    const monthlyStaff = staff.rows
      .filter((e) => e.hire <= f.day && (!e.end || e.end >= f.day))
      .reduce((a, e) => a + num(e.base), 0);
    f.salaries = monthlyStaff / dim + (extrasByDay.get(f.day) ?? 0);
    f.result = f.sales - f.material - f.waste - f.charges - f.salaries;
  }
  return [...map.values()];
}

export function sumFinance(rows: DayFinance[]) {
  const t = rows.reduce(
    (a, r) => ({
      sales: a.sales + r.sales,
      material: a.material + r.material,
      waste: a.waste + r.waste,
      charges: a.charges + r.charges,
      salaries: a.salaries + r.salaries,
      result: a.result + r.result,
    }),
    { sales: 0, material: 0, waste: 0, charges: 0, salaries: 0, result: 0 },
  );
  return { ...t, margin: t.sales > 0 ? (t.result / t.sales) * 100 : 0, foodCostPct: t.sales > 0 ? (t.material / t.sales) * 100 : 0 };
}

export async function salesStats(db: Database, orgId: string, r: DateRange) {
  const x = await db.execute<{ tickets: number; avg: string; purchases: string }>(sql`
    SELECT
      (SELECT count(*)::int FROM sales WHERE organization_id = ${orgId} AND status = 'COMPLETED' AND sold_at >= ${r.from.toISOString()} AND sold_at < ${r.to.toISOString()}) AS tickets,
      (SELECT AVG(total) FROM sales WHERE organization_id = ${orgId} AND status = 'COMPLETED' AND sold_at >= ${r.from.toISOString()} AND sold_at < ${r.to.toISOString()}) AS avg,
      (SELECT COALESCE(SUM(total_cost),0) FROM stock_movements WHERE organization_id = ${orgId} AND type = 'PURCHASE_RECEIPT' AND occurred_at >= ${r.from.toISOString()} AND occurred_at < ${r.to.toISOString()}) AS purchases`);
  const row = x.rows[0];
  return { tickets: row.tickets, avgTicket: num(row.avg), purchases: num(row.purchases) };
}

export interface StockAlert {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  minStock: number;
  maxStock: number;
  value: number;
  avgDaily: number;
  daysLeft: number | null;
  status: "out" | "low" | "soon";
  suggestPacks: number;
  purchaseUnit: string;
  supplier: string | null;
}

export async function stockOverview(db: Database, orgId: string) {
  const r = await db.execute<{
    id: string; name: string; unit: string; qty: string; min: string; max: string | null; avg_cost: string;
    factor: string; buy: string; supplier: string | null; lead: number | null; used14: string; track: string;
  }>(sql`
    SELECT p.id, p.name, u.code AS unit, COALESCE(b.qty, 0) AS qty, p.min_stock AS min, p.max_stock AS max,
           p.avg_cost, p.conversion_factor AS factor, p.purchase_unit_label AS buy, s.name AS supplier,
           s.lead_time_days AS lead, p.tracking_method AS track,
           COALESCE((SELECT -SUM(m.quantity) FROM stock_movements m
                     WHERE m.product_id = p.id AND m.type IN ('SALES_CONSUMPTION','PRODUCTION_CONSUMPTION','MANUAL_CONSUMPTION')
                       AND m.occurred_at >= now() - interval '14 days'), 0) AS used14
    FROM products p
    JOIN units u ON u.id = p.stock_unit_id
    LEFT JOIN suppliers s ON s.id = p.preferred_supplier_id
    LEFT JOIN (SELECT product_id, SUM(quantity) AS qty FROM stock_balances GROUP BY product_id) b ON b.product_id = p.id
    WHERE p.organization_id = ${orgId} AND p.is_active`);

  let value = 0;
  const alerts: StockAlert[] = [];
  for (const p of r.rows) {
    const q = num(p.qty);
    const min = num(p.min);
    const max = p.max ? num(p.max) : min * 3;
    const avgDaily = num(p.used14) / 14;
    const daysLeft = avgDaily > 0 ? Math.max(0, q / avgDaily) : null;
    if (q > 0) value += q * num(p.avg_cost);
    const lead = p.lead ?? 2;
    const status: StockAlert["status"] | null =
      q <= 0 ? "out" : q <= min ? "low" : daysLeft !== null && daysLeft <= lead + 1 ? "soon" : null;
    if (!status || p.track === "REUSABLE_ASSET" && status === "soon") continue;
    const need = Math.max(0, max - q + avgDaily * lead);
    alerts.push({
      id: p.id, name: p.name, unit: p.unit, quantity: q, minStock: min, maxStock: max, value: q * num(p.avg_cost),
      avgDaily, daysLeft, status, suggestPacks: Math.max(1, Math.ceil(need / num(p.factor))), purchaseUnit: p.buy, supplier: p.supplier,
    });
  }
  const order = { out: 0, low: 1, soon: 2 };
  alerts.sort((a, b) => order[a.status] - order[b.status] || (a.daysLeft ?? 99) - (b.daysLeft ?? 99));
  return { value, productCount: r.rows.length, alerts, out: alerts.filter((a) => a.status === "out").length, low: alerts.filter((a) => a.status === "low").length };
}

export async function topIngredients(db: Database, orgId: string, r: DateRange, limit = 6) {
  const x = await db.execute<{ name: string; unit: string; qty: string; cost: string }>(sql`
    SELECT p.name, u.code AS unit, -SUM(m.quantity) AS qty, -SUM(m.total_cost) AS cost
    FROM stock_movements m JOIN products p ON p.id = m.product_id JOIN units u ON u.id = p.stock_unit_id
    WHERE m.organization_id = ${orgId} AND m.type IN ('SALES_CONSUMPTION','PRODUCTION_CONSUMPTION')
      AND m.occurred_at >= ${r.from.toISOString()} AND m.occurred_at < ${r.to.toISOString()}
    GROUP BY p.name, u.code ORDER BY cost DESC LIMIT ${limit}`);
  return x.rows.map((row) => ({ name: row.name, unit: row.unit, qty: num(row.qty), cost: num(row.cost) }));
}

export async function topSellers(db: Database, orgId: string, r: DateRange, limit = 6) {
  const x = await db.execute<{ name: string; qty: string; revenue: string }>(sql`
    SELECT mi.name, SUM(si.quantity) AS qty, SUM(si.quantity * si.unit_price) AS revenue
    FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN menu_items mi ON mi.id = si.menu_item_id
    WHERE s.organization_id = ${orgId} AND s.status = 'COMPLETED'
      AND s.sold_at >= ${r.from.toISOString()} AND s.sold_at < ${r.to.toISOString()}
    GROUP BY mi.name ORDER BY revenue DESC LIMIT ${limit}`);
  return x.rows.map((row) => ({ name: row.name, qty: num(row.qty), revenue: num(row.revenue) }));
}

export async function recentMovements(db: Database, orgId: string, limit = 8) {
  const x = await db.execute<{ id: string; type: string; name: string; unit: string; qty: string; cost: string; at: string; ref: string | null }>(sql`
    SELECT m.id, m.type, p.name, u.code AS unit, m.quantity AS qty, m.total_cost AS cost, m.occurred_at AS at, m.reference AS ref
    FROM stock_movements m JOIN products p ON p.id = m.product_id JOIN units u ON u.id = p.stock_unit_id
    WHERE m.organization_id = ${orgId} AND m.type <> 'OPENING_BALANCE'
    ORDER BY m.occurred_at DESC, m.created_at DESC LIMIT ${limit}`);
  return x.rows.map((row) => ({ ...row, qty: num(row.qty), cost: num(row.cost), at: new Date(row.at) }));
}

export function chartWindow(r: DateRange): { from: Date; to: Date } {
  // Short ranges still show 14 days of context in the trend chart.
  const days = Math.round((r.to.getTime() - r.from.getTime()) / 86400e3);
  if (days >= 14) return { from: r.from, to: r.to };
  const from = new Date(r.to);
  from.setDate(from.getDate() - 14);
  return { from, to: r.to };
}

export { isoDate };

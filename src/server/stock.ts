import { CANCELLABLE_SOURCES } from "@/domain/stock-ops";
import "server-only";
import { sql } from "drizzle-orm";
import type { Database } from "@/db/client";

const num = (v: unknown) => Number(v ?? 0);

/** "Œufs" → "oeufs", "Café" → "cafe": people search without accents. */
export const fold = (t: string) => t.toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

export type StockStatus = "ok" | "low" | "out";

export interface ProductRow {
  id: string;
  name: string;
  sku: string;
  category: string;
  categoryId: string;
  unit: string;
  quantity: number;
  minStock: number;
  maxStock: number | null;
  avgCost: number;
  value: number;
  purchaseUnit: string;
  factor: number;
  supplier: string | null;
  supplierId: string | null;
  location: string | null;
  tracking: string;
  status: StockStatus;
  avgDaily: number;
  daysLeft: number | null;
}

export async function listProducts(db: Database, orgId: string, f: { q?: string; cat?: string; status?: string; id?: string } = {}): Promise<ProductRow[]> {
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT p.id, p.name, p.sku, c.name AS category, c.id AS category_id, u.code AS unit, COALESCE(b.qty, 0) AS qty,
           p.min_stock, p.max_stock, p.avg_cost, p.purchase_unit_label, p.conversion_factor, s.name AS supplier, s.id AS supplier_id,
           l.name AS location, p.tracking_method,
           COALESCE((SELECT -SUM(m.quantity) FROM stock_movements m
                     WHERE m.product_id = p.id AND m.type IN ('SALES_CONSUMPTION','PRODUCTION_CONSUMPTION','MANUAL_CONSUMPTION')
                       AND m.occurred_at >= now() - interval '14 days'
                       AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id)), 0) AS used14
    FROM products p
    JOIN categories c ON c.id = p.category_id
    JOIN units u ON u.id = p.stock_unit_id
    LEFT JOIN suppliers s ON s.id = p.preferred_supplier_id
    LEFT JOIN locations l ON l.id = p.default_location_id
    LEFT JOIN (SELECT product_id, SUM(quantity) AS qty FROM stock_balances GROUP BY product_id) b ON b.product_id = p.id
    WHERE p.organization_id = ${orgId} AND p.is_active
      AND (${f.id ?? null}::uuid IS NULL OR p.id = ${f.id ?? null}::uuid)
      AND (${f.cat ?? ""} = '' OR c.id::text = ${f.cat ?? ""})
    ORDER BY c.sort_order, p.name`);

  const rows = r.rows.map((p): ProductRow => {
    const quantity = num(p.qty);
    const minStock = num(p.min_stock);
    const avgDaily = num(p.used14) / 14;
    return {
      id: p.id!, name: p.name!, sku: p.sku!, category: p.category!, categoryId: p.category_id!, unit: p.unit!,
      quantity, minStock, maxStock: p.max_stock === null ? null : num(p.max_stock), avgCost: num(p.avg_cost), value: Math.max(0, quantity) * num(p.avg_cost),
      purchaseUnit: p.purchase_unit_label!, factor: num(p.conversion_factor), supplier: p.supplier, supplierId: p.supplier_id,
      location: p.location, tracking: p.tracking_method!,
      status: quantity <= 0 ? "out" : quantity <= minStock ? "low" : "ok",
      avgDaily, daysLeft: avgDaily > 0 ? Math.max(0, quantity / avgDaily) : null,
    };
  });
  const needle = fold(f.q ?? "");
  return rows.filter((x) => (!f.status || x.status === f.status) && (!needle || fold(x.name).includes(needle) || fold(x.sku).includes(needle)));
}

export interface MovementRow {
  id: string;
  type: string;
  productId: string;
  product: string;
  unit: string;
  quantity: number;
  totalCost: number;
  at: Date;
  reference: string | null;
  notes: string | null;
  user: string | null;
  /** Name of the storage place this line touched. */
  place: string | null;
  /** True when a person may cancel this line from the screen. */
  cancellable: boolean;
  cancelled: boolean;
}

export const PAGE_SIZE = 25;

export async function listMovements(
  db: Database,
  orgId: string,
  f: { productId?: string; kind?: string; page?: number; limit?: number; /** only what a person typed or scanned and can still cancel */ undoable?: boolean } = {},
): Promise<{ rows: MovementRow[]; total: number }> {
  const limit = f.limit ?? PAGE_SIZE;
  const offset = ((f.page ?? 1) - 1) * limit;
  // kind: in = entrées, out = sorties (ventes, consommation), loss = pertes & casse, fix = corrections
  const kind = f.kind ?? "";
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT m.id, m.type, p.id AS product_id, p.name AS product, u.code AS unit, m.quantity, m.total_cost,
           m.occurred_at, m.reference, m.notes, us.name AS user_name, pl.name AS place, count(*) OVER() AS total, m.source_type,
           EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id) AS reversed
    FROM stock_movements m
    JOIN products p ON p.id = m.product_id
    JOIN units u ON u.id = p.stock_unit_id
    LEFT JOIN users us ON us.id = m.user_id
    LEFT JOIN locations pl ON pl.id = m.location_id
    WHERE m.organization_id = ${orgId}
      AND (${f.productId ?? null}::uuid IS NULL OR m.product_id = ${f.productId ?? null}::uuid)
      AND (${kind} = ''
        OR (${kind} = 'in' AND m.type IN ('PURCHASE_RECEIPT','OPENING_BALANCE','CUSTOMER_RETURN','PRODUCTION_OUTPUT'))
        OR (${kind} = 'out' AND m.type IN ('SALES_CONSUMPTION','MANUAL_CONSUMPTION','PRODUCTION_CONSUMPTION'))
        OR (${kind} = 'loss' AND m.type IN ('WASTE','BREAKAGE'))
        OR (${kind} = 'fix' AND m.type IN ('INVENTORY_ADJUSTMENT','REVERSAL','STOCK_TRANSFER')))
      AND (${!f.undoable} OR (m.type <> 'REVERSAL' AND m.source_type IN (${sql.join(CANCELLABLE_SOURCES.map((x) => sql`${x}`), sql`, `)})
        AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id)))
    ORDER BY m.occurred_at DESC, m.created_at DESC
    LIMIT ${limit} OFFSET ${offset}`);
  return {
    total: num(r.rows[0]?.total),
    rows: r.rows.map((m) => ({
      id: m.id!, type: m.type!, productId: m.product_id!, product: m.product!, unit: m.unit!, quantity: num(m.quantity),
      totalCost: num(m.total_cost), at: new Date(m.occurred_at!), reference: m.reference, notes: m.notes, user: m.user_name, place: m.place,
      cancelled: String(m.reversed) === "true" || String(m.reversed) === "t",
      cancellable: m.type !== "REVERSAL" && CANCELLABLE_SOURCES.includes(m.source_type ?? "") && !(String(m.reversed) === "true" || String(m.reversed) === "t"),
    })),
  };
}

export const MOVEMENT_LABEL: Record<string, { label: string; tone: "ok" | "neutral" | "bad" | "warn" | "accent" }> = {
  OPENING_BALANCE: { label: "Stock de départ", tone: "neutral" },
  PURCHASE_RECEIPT: { label: "Entrée", tone: "ok" },
  SALES_CONSUMPTION: { label: "Ventes", tone: "neutral" },
  MANUAL_CONSUMPTION: { label: "Utilisé", tone: "neutral" },
  PRODUCTION_CONSUMPTION: { label: "Préparation", tone: "neutral" },
  PRODUCTION_OUTPUT: { label: "Préparé", tone: "ok" },
  WASTE: { label: "Perte", tone: "bad" },
  BREAKAGE: { label: "Casse", tone: "bad" },
  INVENTORY_ADJUSTMENT: { label: "Correction", tone: "warn" },
  STOCK_TRANSFER: { label: "Transfert", tone: "accent" },
  CUSTOMER_RETURN: { label: "Retour", tone: "accent" },
  REVERSAL: { label: "Annulation", tone: "warn" },
};

export interface PlaceStock { id: string; name: string; value: number; low: number; items: { product: ProductRow; quantity: number; value: number }[] }

/** What each department holds, and in which departments each product is. */
export async function stockByPlace(db: Database, orgId: string): Promise<{ places: PlaceStock[]; products: ProductRow[] }> {
  const [products, r] = await Promise.all([
    listProducts(db, orgId),
    db.execute<{ id: string; name: string; product_id: string | null; quantity: string | null }>(sql`
      SELECT l.id, l.name, b.product_id, b.quantity
      FROM locations l LEFT JOIN stock_balances b ON b.location_id = l.id AND abs(b.quantity) > 0.000001
      WHERE l.organization_id = ${orgId} AND (l.is_active OR b.product_id IS NOT NULL)
      ORDER BY l.name, l.id`),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const places = new Map<string, PlaceStock>();
  for (const x of r.rows) {
    const place = places.get(x.id) ?? { id: x.id, name: x.name, value: 0, low: 0, items: [] };
    places.set(x.id, place);
    const product = x.product_id ? byId.get(x.product_id) : undefined;
    if (!product) continue;
    const quantity = num(x.quantity), value = Math.max(0, quantity) * product.avgCost;
    place.items.push({ product, quantity, value });
    place.value += value;
    if (product.status !== "ok") place.low++;
  }
  for (const p of places.values()) p.items.sort((a, b) => a.product.name.localeCompare(b.product.name, "fr"));
  return { places: [...places.values()], products: [...products].sort((a, b) => a.name.localeCompare(b.name, "fr")) };
}

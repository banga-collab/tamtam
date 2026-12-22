import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { asc, eq, sql } from "drizzle-orm";
import { Card, PageHeader } from "@/components/ui/primitives";
import { suppliers } from "@/db/schema";
import { displayUnit } from "@/domain/stock-ops";
import { MARKET_SUPPLIER } from "@/domain/stock-plus";
import { listPlaces } from "@/domain/stock-places";
import { dateShort, isoDate, mad, timeShort } from "@/lib/format";
import { getContext } from "@/server/context";
import { QuickPurchase, type BuyProduct } from "./purchase-ui";

export const metadata = { title: "Achat rapide" };

export default async function QuickPurchasePage() {
  const { db, org } = await getContext("purchases");
  const sups = (await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.organizationId, org.id)).orderBy(asc(suppliers.name))).filter((s) => s.name !== MARKET_SUPPLIER);
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT p.id, p.name, c.name AS category, u.code AS unit, p.avg_cost, p.track_expiry, p.shelf_life_days, p.default_location_id AS main
    FROM products p JOIN categories c ON c.id = p.category_id JOIN units u ON u.id = p.stock_unit_id
    WHERE p.organization_id = ${org.id} AND p.is_active AND NOT EXISTS (SELECT 1 FROM recipes rc WHERE rc.output_product_id = p.id)
    ORDER BY c.sort_order, p.name`);
  const products: BuyProduct[] = r.rows.map((p) => {
    const du = displayUnit(p.unit!);
    const shelf = p.shelf_life_days ? Number(p.shelf_life_days) : null;
    return {
      id: p.id!, name: p.name!, category: p.category!, main: p.main, unit: du.label, factor: du.factor, usual: Number(p.avg_cost) * du.factor,
      datable: String(p.track_expiry) === "true" || String(p.track_expiry) === "t" || shelf !== null,
      expiry: shelf ? isoDate(new Date(Date.now() + shelf * 864e5)) : null,
    };
  });
  const places = await listPlaces(db, org.id);
  const recent = await db.execute<Record<string, string | null>>(sql`
    SELECT g.id, g.received_at, g.paid_amount, g.payment_method, s.name AS supplier,
      (SELECT string_agg(p.name, ', ' ORDER BY p.name) FROM goods_receipt_items i JOIN products p ON p.id = i.product_id WHERE i.goods_receipt_id = g.id) AS items
    FROM goods_receipts g JOIN suppliers s ON s.id = g.supplier_id
    WHERE g.organization_id = ${org.id} AND g.payment_method IS NOT NULL ORDER BY g.received_at DESC LIMIT 8`);
  const PAY: Record<string, string> = { CASH: "espèces", CARD: "carte", TRANSFER: "virement", CHEQUE: "chèque" };
  return (
    <div className="animate-rise">
      <Link href="/produits" className="mb-3 inline-flex h-11 items-center gap-1.5 text-[14px] text-muted hover:text-ink"><ArrowLeft className="size-4" /> Retour au stock</Link>
      <PageHeader title="Achat rapide" description="Ce que vous venez d'acheter et de payer. Le stock monte tout de suite." />
      <QuickPurchase products={products} suppliers={sups} places={places} />
      {recent.rows.length > 0 && (
        <Card className="mt-6 overflow-hidden">
          <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">Derniers achats payés sur place</h2>
          <ul>
            {recent.rows.map((g) => (
              <li key={g.id} className="flex items-center gap-4 border-b border-line/70 px-5 py-3 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px]">{g.items}</div>
                  <div className="text-[13.5px] text-muted">{dateShort(new Date(g.received_at!))} à {timeShort(new Date(g.received_at!))} · {g.supplier} · {PAY[g.payment_method!] ?? g.payment_method}</div>
                </div>
                <span className="num text-[16px] font-semibold">{mad(Number(g.paid_amount))}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3 text-[13.5px] text-muted">Ces achats ne sont pas ajoutés aux charges : la marchandise est comptée dans le résultat au moment où elle est utilisée, pas deux fois.</p>
        </Card>
      )}
    </div>
  );
}

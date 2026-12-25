import { ArrowLeft, Tags } from "lucide-react";
import Link from "next/link";
import { and, asc, eq, sql } from "drizzle-orm";
import { PageHeader } from "@/components/ui/primitives";
import { locations, productBarcodes, products, stockBalances, units } from "@/db/schema";
import { displayUnit } from "@/domain/stock-ops";
import { getContext } from "@/server/context";
import { ScanScreen } from "./scan-ui";

export const metadata = { title: "Scanner" };

export default async function ScannerPage() {
  const { db, org } = await getContext("stock");
  const prods = await db
    .select({
      id: products.id, name: products.name, unit: units.code, pack: products.purchaseUnitLabel, factor: products.conversionFactor, main: products.defaultLocationId,
      stock: sql<string>`COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id = ${products.id}), 0)`,
    })
    .from(products).innerJoin(units, eq(units.id, products.stockUnitId))
    .where(and(eq(products.organizationId, org.id), eq(products.isActive, true)))
    .orderBy(asc(products.name));
  const codes = await db.select().from(productBarcodes).where(eq(productBarcodes.organizationId, org.id)).orderBy(asc(productBarcodes.createdAt));
  const places = await db.select({ id: locations.id, name: locations.name }).from(locations)
    .where(and(eq(locations.organizationId, org.id), eq(locations.isActive, true))).orderBy(asc(locations.name));
  const balances = await db.select({ productId: stockBalances.productId, placeId: stockBalances.locationId, q: stockBalances.quantity }).from(stockBalances).where(eq(stockBalances.organizationId, org.id));
  const at = new Map<string, Record<string, number>>();
  for (const b of balances) at.set(b.productId, { ...at.get(b.productId), [b.placeId]: Number(b.q) });
  return (
    <>
      <PageHeader title="Scanner" description="Scannez un département ou un article."
        actions={<>
          <Link href="/etiquettes" className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-surface px-5 text-[15px] font-semibold active:bg-subtle"><Tags className="size-4" /> Étiquettes</Link>
          <Link href="/produits" className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-5 text-[15px] font-semibold active:bg-subtle"><ArrowLeft className="size-4" /> Retour au stock</Link>
        </>} />
      <ScanScreen
        places={places}
        products={prods.map((p) => {
          const d = displayUnit(p.unit);
          return { id: p.id, name: p.name, unitLabel: d.label, unitFactor: d.factor, pack: p.pack, packUnits: Number(p.factor), stock: Number(p.stock), main: p.main ?? "", at: at.get(p.id) ?? {} };
        })}
        codes={codes.map((c) => ({ id: c.id, code: c.code, productId: c.productId, unitsPerScan: Number(c.unitsPerScan), label: c.label }))}
      />
    </>
  );
}

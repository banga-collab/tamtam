import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/primitives";
import { locations, products, stockBalances, units } from "@/db/schema";
import { displayUnit } from "@/domain/stock-ops";
import { getContext } from "@/server/context";
import { MoveScreen } from "./move-ui";

export const metadata = { title: "Déplacer" };

export default async function MovePage({ searchParams }: PageProps<"/deplacer">) {
  const { db, org } = await getContext("stock");
  const sp = await searchParams;
  const [places, prods, bals] = await Promise.all([
    db.select({ id: locations.id, name: locations.name }).from(locations).where(and(eq(locations.organizationId, org.id), eq(locations.isActive, true))).orderBy(asc(locations.name)),
    db.select({ id: products.id, name: products.name, unit: units.code }).from(products).innerJoin(units, eq(units.id, products.stockUnitId))
      .where(and(eq(products.organizationId, org.id), eq(products.isActive, true))).orderBy(asc(products.name)),
    db.select({ productId: stockBalances.productId, locationId: stockBalances.locationId, quantity: stockBalances.quantity }).from(stockBalances).where(eq(stockBalances.organizationId, org.id)),
  ]);
  return (
    <>
      <PageHeader title="Déplacer un produit" description="Trois gestes : le produit, d'où il part, où il va."
        actions={<Link href="/produits" className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-5 text-[15px] font-semibold active:bg-subtle"><ArrowLeft className="size-4" /> Retour au stock</Link>} />
      <MoveScreen
        places={places}
        start={typeof sp.p === "string" ? sp.p : undefined}
        products={prods.map((p) => {
          const d = displayUnit(p.unit);
          // Stock per place, in the unit shown on screen (kg, L, pieces).
          const at: Record<string, number> = {};
          for (const b of bals) if (b.productId === p.id) at[b.locationId] = Number(b.quantity) / d.factor;
          return { id: p.id, name: p.name, unit: d.label, at };
        })}
      />
    </>
  );
}

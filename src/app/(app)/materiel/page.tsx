import { sql } from "drizzle-orm";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import { mad, n } from "@/lib/format";
import { getContext } from "@/server/context";
import { listProducts } from "@/server/stock";
import { AddLoss } from "../pertes/loss-ui";

export const metadata = { title: "Matériel" };

/** Tasses, verres, assiettes : le stock ne baisse pas à la vente, seulement en cas de casse ou de perte. */
export default async function EquipmentPage() {
  const { db, org } = await getContext("stock");
  const items = (await listProducts(db, org.id)).filter((p) => p.tracking === "REUSABLE_ASSET");
  const r = await db.execute<{ product_id: string; broken: string; lost: string; cost: string }>(sql`
    SELECT w.product_id, COALESCE(SUM(w.quantity) FILTER (WHERE w.reason = 'BROKEN'), 0) AS broken,
           COALESCE(SUM(w.quantity) FILTER (WHERE w.reason <> 'BROKEN'), 0) AS lost, COALESCE(SUM(w.estimated_loss), 0) AS cost
    FROM waste_records w WHERE w.organization_id = ${org.id} AND w.occurred_at >= now() - interval '30 days' GROUP BY w.product_id`);
  const loss = new Map(r.rows.map((x) => [x.product_id, x]));
  return (
    <div className="animate-rise">
      <PageHeader title="Matériel" description="Tasses, verres, assiettes… Ils ne sortent du stock qu'en cas de casse ou de perte."
        actions={items.length > 0 ? <AddLoss label="Déclarer une casse" only={["BROKEN", "LOST"]} products={items.map((p) => ({ id: p.id, name: p.name, unit: "pièces" }))} /> : undefined} />
      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <Empty title="Aucun matériel" text="Ajoutez un produit dans Stock en cochant « C'est du matériel réutilisable »." action={<LinkButton href="/produits" variant="primary">Aller au stock</LinkButton>} />
        ) : (
          <ul>
            {items.map((p) => {
              const l = loss.get(p.id);
              return (
                <li key={p.id} className="border-b border-line/70 last:border-0">
                  <Link href={`/produits/${p.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-subtle/50">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[16px] font-medium">{p.name}{p.status !== "ok" && <Badge tone={p.status === "out" ? "bad" : "accent"}>{p.status === "out" ? "Plus aucun" : "À racheter"}</Badge>}</div>
                      <div className="num text-[13.5px] text-muted">30 derniers jours : {n(Number(l?.broken ?? 0))} cassés · {n(Number(l?.lost ?? 0))} perdus{l ? ` · ${mad(Number(l.cost))}` : ""}</div>
                    </div>
                    <div className="text-right">
                      <div className="num text-[17px] font-semibold">{n(Math.max(0, p.quantity))}</div>
                      <div className="text-[12.5px] text-muted">en service</div>
                    </div>
                    <ChevronRight className="size-4 text-faint" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

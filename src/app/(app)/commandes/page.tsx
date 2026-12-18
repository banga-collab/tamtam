import { sql } from "drizzle-orm";
import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import { dateShort, mad } from "@/lib/format";
import { PO_STATUS } from "@/lib/labels";
import { displayUnit } from "@/domain/stock-ops";
import { orderSuggestions } from "@/domain/stock-insights";
import { n } from "@/lib/format";
import { getContext } from "@/server/context";

export const metadata = { title: "Commandes" };

export default async function OrdersPage() {
  const { db, org } = await getContext("purchases");
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT o.id, o.number, o.status, o.created_at, o.expected_at::text AS expected, s.name AS supplier,
      (SELECT COALESCE(SUM(i.quantity * i.unit_price), 0) FROM purchase_order_items i WHERE i.purchase_order_id = o.id) AS total,
      (SELECT count(*)::int FROM purchase_order_items i WHERE i.purchase_order_id = o.id) AS lines
    FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id
    WHERE o.organization_id = ${org.id} ORDER BY o.created_at DESC LIMIT 100`);
  const todo = await orderSuggestions(db, org.id);
  const groups = [...new Set(todo.map((x) => x.supplierId ?? ""))].map((id) => ({ id, name: todo.find((x) => (x.supplierId ?? "") === id)!.supplier ?? "Sans fournisseur", items: todo.filter((x) => (x.supplierId ?? "") === id) }));
  return (
    <div className="animate-rise">
      <PageHeader title="Commandes" description="Une commande ne change pas le stock. Le stock monte quand vous recevez la livraison."
        actions={<LinkButton href="/commandes/nouvelle" variant="primary"><Plus className="size-4" /> Nouvelle commande</LinkButton>} />
      {groups.length > 0 && (
        <div className="mb-5">
          <h2 className="mb-2 text-[15px] font-semibold">À commander <span className="font-normal text-muted">· d'après ce qui a été utilisé ces 14 derniers jours</span></h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {groups.map((g) => (
              <Card key={g.id} className="overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-line bg-subtle/60 px-5 py-2.5">
                  <span className="text-[15px] font-medium">{g.name}</span>
                  {g.id && <LinkButton href={`/commandes/nouvelle?f=${g.id}`} variant="primary" size="sm">Commander</LinkButton>}
                </div>
                <ul>
                  {g.items.map((x) => {
                    const du = displayUnit(x.unit);
                    return (
                      <li key={x.productId} className="flex items-center gap-3 border-b border-line/70 px-5 py-2.5 last:border-0">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-[15.5px] font-medium">{x.name}{x.reason === "out" && <Badge tone="bad">Épuisé</Badge>}</div>
                          <div className="num text-[13.5px] text-muted">
                            Reste {n(Math.max(0, x.quantity) / du.factor)} {du.label}
                            {x.avgDaily > 0 && <> · {n(x.avgDaily / du.factor)} {du.label} par jour</>}
                            {x.daysLeft !== null && x.reason !== "out" && <> · {x.daysLeft < 1 ? "moins d'un jour" : `${Math.floor(x.daysLeft)} jour${x.daysLeft >= 2 ? "s" : ""}`} de stock</>}
                          </div>
                        </div>
                        <div className="text-right"><div className="num text-[16px] font-semibold">{x.packs} ×</div><div className="text-[13px] text-muted">{x.purchaseUnit}</div></div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ))}
          </div>
        </div>
      )}
      <Card className="overflow-hidden">
        {r.rows.length === 0 ? (
          <Empty title="Aucune commande" text="Passez votre première commande à un fournisseur." action={<LinkButton href="/commandes/nouvelle" variant="primary">Nouvelle commande</LinkButton>} />
        ) : (
          <ul>
            {r.rows.map((o) => {
              const st = PO_STATUS[o.status!];
              return (
                <li key={o.id} className="border-b border-line/70 last:border-0">
                  <Link href={`/commandes/${o.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-subtle/50">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="text-[16px] font-medium">{o.supplier}</span><Badge tone={st.tone}>{st.label}</Badge></div>
                      <div className="num text-[13.5px] text-muted">{o.number} · {dateShort(new Date(o.created_at!))} · {o.lines} produits{o.expected ? ` · prévue le ${dateShort(o.expected)}` : ""}</div>
                    </div>
                    <div className="num text-[16px] font-semibold">{mad(Number(o.total))}</div>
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

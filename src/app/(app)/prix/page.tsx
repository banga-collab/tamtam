import { TrendingDown, TrendingUp } from "lucide-react";
import { Badge, Card, Empty, PageHeader } from "@/components/ui/primitives";
import { displayUnit } from "@/domain/stock-ops";
import { priceChanges } from "@/domain/stock-insights";
import { cn } from "@/lib/cn";
import { dateShort, mad, pct } from "@/lib/format";
import { getContext } from "@/server/context";

export const metadata = { title: "Prix d'achat" };

export default async function PricesPage() {
  const { db, org } = await getContext("purchases");
  const list = await priceChanges(db, org.id);
  return (
    <div className="animate-rise">
      <PageHeader title="Prix d'achat" description="Les produits dont le prix a changé d'au moins 3 % entre les deux derniers achats (45 derniers jours), et les plats touchés." />
      {list.length === 0 ? (
        <Card><Empty title="Aucun changement de prix" text="Les prix de vos derniers achats sont stables." /></Card>
      ) : (
        <div className="space-y-3">
          {list.map((c) => {
            const du = displayUnit(c.unit);
            const up = c.changePct > 0;
            const per = du.label === "pièces" ? "pièce" : du.label;
            return (
              <Card key={c.productId} className="overflow-hidden">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
                  <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", up ? "bg-bad-soft text-bad" : "bg-ok-soft text-ok")}>{up ? <TrendingUp className="size-5" /> : <TrendingDown className="size-5" />}</span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[17px] font-semibold">{c.name}</h2>
                    <p className="num text-[14px] text-muted">{mad(c.oldCost * du.factor, { decimals: true })} → <b className="font-medium text-ink">{mad(c.newCost * du.factor, { decimals: true })}</b> par {per} · achat du {dateShort(c.at)}</p>
                  </div>
                  <span className={cn("num text-[20px] font-semibold", up ? "text-bad" : "text-ok")}>{up ? "+" : "−"}{pct(Math.abs(c.changePct), 0)}</span>
                </div>
                {c.dishes.length > 0 && (
                  <ul className="border-t border-line bg-subtle/40">
                    {c.dishes.slice(0, 6).map((d) => (
                      <li key={d.name} className="flex items-center justify-between gap-3 border-b border-line/60 px-5 py-2 text-[14.5px] last:border-0">
                        <span className="min-w-0 truncate">{d.name} <span className="num text-muted">· {up ? "+" : "−"}{mad(Math.abs(d.extraPerPortion), { decimals: true })} par portion</span></span>
                        <Badge tone={d.margin < 50 ? "bad" : d.margin < 65 ? "warn" : "ok"}>marge {pct(d.margin, 0)}</Badge>
                      </li>
                    ))}
                    {c.dishes.length > 6 && <li className="px-5 py-2 text-[13.5px] text-muted">et {c.dishes.length - 6} autres plats</li>}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

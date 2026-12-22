import { sql } from "drizzle-orm";
import Link from "next/link";
import { Badge, Card, Empty, PageHeader, Stat } from "@/components/ui/primitives";
import { displayUnit } from "@/domain/stock-ops";
import { dateShort, isoDate, mad, monthLabel, qty } from "@/lib/format";
import { WASTE_REASON } from "@/lib/labels";
import { getContext } from "@/server/context";
import { listProducts } from "@/server/stock";
import { AddLoss } from "./loss-ui";

export const metadata = { title: "Pertes" };
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export default async function LossesPage({ searchParams }: PageProps<"/pertes">) {
  const sp = await searchParams;
  const now = new Date();
  const month = typeof sp.m === "string" && /^\d{4}-\d{2}$/.test(sp.m) ? new Date(Number(sp.m.slice(0, 4)), Number(sp.m.slice(5)) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const prev = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const { db, org } = await getContext("stock");
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT w.id, w.quantity, w.reason, w.estimated_loss, w.occurred_at, w.notes, p.id AS product_id, p.name, u.code AS unit, us.name AS by_name
    FROM waste_records w JOIN products p ON p.id = w.product_id JOIN units u ON u.id = p.stock_unit_id LEFT JOIN users us ON us.id = w.responsible_user_id
    WHERE w.organization_id = ${org.id} AND w.occurred_at >= ${month.toISOString()} AND w.occurred_at < ${next.toISOString()}
    ORDER BY w.occurred_at DESC`);
  const total = r.rows.reduce((a, w) => a + Number(w.estimated_loss), 0);
  const byReason = Object.entries(r.rows.reduce<Record<string, number>>((a, w) => ({ ...a, [w.reason!]: (a[w.reason!] ?? 0) + Number(w.estimated_loss) }), {})).sort((a, b) => b[1] - a[1]);
  const prods = (await listProducts(db, org.id)).map((p) => ({ id: p.id, name: p.name, unit: displayUnit(p.unit).label }));

  return (
    <div className="animate-rise">
      <PageHeader title="Pertes" description="Ce qui a été jeté, cassé ou perdu, et ce que cela a coûté."
        actions={<>
          <div className="flex h-12 items-center overflow-hidden rounded-full bg-surface shadow-card">
            <Link href={`/pertes?m=${ym(prev)}`} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Mois précédent">‹</Link>
            <span className="px-1 text-[15px]">{monthLabel(month)}</span>
            {isoDate(next) <= isoDate(now) ? <Link href={`/pertes?m=${ym(next)}`} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Mois suivant">›</Link> : <span className="w-10" />}
          </div>
          <AddLoss products={prods} />
        </>} />
      <Card className="mb-5 flex flex-wrap gap-x-10 gap-y-4 px-6 py-5">
        <Stat label="Perdu ce mois" value={mad(total)} tone={total > 0 ? "bad" : undefined} />
        {byReason.map(([k, v]) => <Stat key={k} label={WASTE_REASON[k] ?? k} value={mad(v)} />)}
      </Card>
      <Card className="overflow-hidden">
        {r.rows.length === 0 ? (
          <Empty title="Aucune perte ce mois" text="Déclarez ici ce qui est jeté ou cassé pour connaître le vrai coût." />
        ) : (
          <ul>
            {r.rows.map((w) => (
              <li key={w.id} className="flex items-center gap-4 border-b border-line/70 px-5 py-3 last:border-0">
                <span className="num w-16 shrink-0 text-[15px] text-muted">{dateShort(new Date(w.occurred_at!))}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><Link href={`/produits/${w.product_id}`} className="inline-flex min-h-11 items-center text-[16px] font-medium hover:underline">{w.name}</Link><Badge tone="bad">{WASTE_REASON[w.reason!] ?? w.reason}</Badge></div>
                  {(w.notes || w.by_name) && <div className="truncate text-[14px] text-muted">{[w.notes, w.by_name].filter(Boolean).join(" · ")}</div>}
                </div>
                <div className="text-right">
                  <div className="num text-[16px] font-semibold">{qty(Number(w.quantity), w.unit!)}</div>
                  <div className="num text-[13px] text-bad">{mad(Number(w.estimated_loss), { decimals: true })}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-line px-5 py-3 text-[14px] text-muted">Pour annuler une perte saisie par erreur, ouvrez l'Historique et utilisez « Annuler » sur la ligne.</p>
      </Card>
    </div>
  );
}

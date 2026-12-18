import Link from "next/link";
import { redirect } from "next/navigation";
import { NAV } from "@/components/shell/nav";
import { generateRecurringExpenses } from "@/server/recurring";
import { FinanceChart } from "@/components/charts/finance-chart";
import { Card, CardHeader, Empty, PageHeader, Segmented } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { dateLong, mad, n, qty } from "@/lib/format";
import { getContext } from "@/server/context";
import { chartWindow, dailyFinance, salesStats, stockOverview, sumFinance, topSellers } from "@/server/dashboard";
import { RANGES, resolveRange } from "@/server/ranges";

export const metadata = { title: "Tableau de bord" };

/**
 * One question per block:
 *   1. Est-ce que je gagne de l'argent ?   → le ticket du résultat
 *   2. Qu'est-ce que je dois commander ?   → À commander
 *   3. Comment ça évolue ?                 → Ventes et dépenses par jour
 *   4. Qu'est-ce qui se vend ?             → Meilleures ventes
 */
export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const sp = await searchParams;
  const range = resolveRange(typeof sp.range === "string" ? sp.range : undefined);
  const ctx = await getContext();
  const { db, org, user } = ctx;
  // The dashboard shows money. Roles without it start on their own first page.
  if (!ctx.can("reports")) {
    const first = NAV.flatMap((g) => g.items).find((i) => ctx.can(i.module));
    redirect(first ? first.href : "/acces-refuse");
  }
  await generateRecurringExpenses(db, org.id);

  const win = chartWindow(range);
  const [days, series, stats, stock, sellers] = await Promise.all([
    dailyFinance(db, org.id, range.from, range.to),
    dailyFinance(db, org.id, win.from, win.to),
    salesStats(db, org.id, range),
    stockOverview(db, org.id),
    topSellers(db, org.id, range, 5),
  ]);
  const t = sumFinance(days);
  const gain = t.result >= 0;
  const maxSell = Math.max(1, ...sellers.map((s) => s.revenue));
  const lines = [
    { label: "Marchandise utilisée", value: t.material },
    { label: "Pertes et casse", value: t.waste },
    { label: "Charges", value: t.charges },
    { label: "Salaires", value: t.salaries },
  ];

  return (
    <div className="animate-rise">
      <PageHeader
        title={`Bonjour ${user.name.split(" ")[0]}`}
        description={<span className="inline-block first-letter:uppercase">{dateLong(new Date())}</span>}
        actions={<Segmented active={range.key} items={RANGES.map((r) => ({ key: r.key, label: r.label, href: `/?range=${r.key}` }))} />}
      />

      <div className="mb-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
        {/* 1 — Le résultat, présenté comme un ticket */}
        <Card className="overflow-hidden">
          <div className={cn("px-7 py-7", gain ? "bg-ok-soft" : "bg-bad-soft")}>
            <div className="text-[15px] text-ink-2">{gain ? "Vous avez gagné" : "Vous avez perdu"} · {range.label.toLowerCase()}</div>
            <div className={cn("num mt-1 text-[44px] font-semibold leading-none tracking-[-0.03em]", gain ? "text-ok" : "text-bad")}>
              {mad(Math.abs(t.result))}
            </div>
            {range.key === "today" && <div className="mt-2 text-[14px] text-muted">Journée en cours : le chiffre évolue avec les ventes.</div>}
          </div>
          <dl className="px-7 py-5 text-[16px]">
            <div className="flex justify-between py-2">
              <dt className="font-[family-name:var(--font-display)] font-medium">Ventes</dt>
              <dd className="num font-semibold">{mad(t.sales)}</dd>
            </div>
            {lines.map((l) => (
              <div key={l.label} className="flex justify-between border-t border-dashed border-line py-2 text-ink-2">
                <dt>{l.label}</dt>
                <dd className="num">−{mad(l.value)}</dd>
              </div>
            ))}
            <div className="mt-1 flex justify-between border-t-2 border-ink pt-3">
              <dt className="font-[family-name:var(--font-display)] font-semibold">{gain ? "Gain" : "Perte"}</dt>
              <dd className={cn("num font-semibold", gain ? "text-ok" : "text-bad")}>{mad(Math.abs(t.result))}</dd>
            </div>
          </dl>
          <div className="border-t border-line bg-subtle/60 px-7 py-3 text-[14px] text-muted">
            {stats.tickets} tickets · {mad(stats.avgTicket)} par ticket en moyenne
          </div>
        </Card>

        {/* 2 — À commander */}
        <Card id="alertes" className="flex flex-col">
          <CardHeader
            className="px-7 pt-6"
            title={<span className="text-[18px]">À commander</span>}
            hint={stock.alerts.length ? `${stock.alerts.length} produits bientôt épuisés` : undefined}
          />
          {stock.alerts.length === 0 ? (
            <Empty title="Rien à commander" text="Tous vos produits sont au-dessus du stock minimum." />
          ) : (
            <ul className="flex-1 px-7 pb-3">
              {stock.alerts.slice(0, 6).map((a) => (
                <li key={a.id} className="border-t border-line first:border-0"><Link href={`/produits/${a.id}`} className="-mx-3 flex items-center gap-4 rounded-lg px-3 py-3.5 hover:bg-subtle/60">
                  <span className={cn("size-2.5 shrink-0 rounded-full", a.status === "out" ? "bg-bad" : a.status === "low" ? "bg-accent" : "bg-faint")} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-[family-name:var(--font-display)] text-[16px] font-medium">{a.name}</div>
                    <div className="text-[14px] text-muted">
                      {a.status === "out" ? "Rupture de stock" : `Il reste ${qty(a.quantity, a.unit)}`}
                      {a.daysLeft !== null && a.status !== "out" && ` · ${a.daysLeft < 1 ? "moins d'un jour" : `environ ${Math.floor(a.daysLeft)} jour${a.daysLeft >= 2 ? "s" : ""}`}`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="num text-[16px] font-semibold">{a.suggestPacks} ×</div>
                    <div className="max-w-[150px] truncate text-[13px] text-muted">{a.purchaseUnit}</div>
                  </div>
                </Link></li>
              ))}
            </ul>
          )}
          <div className="mt-auto border-t border-line bg-subtle/60 px-7 py-3 text-[14px] text-muted">
            Valeur du stock : <span className="num font-medium text-ink">{mad(stock.value)}</span> · {stock.productCount} produits
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        {/* 3 — Évolution */}
        <Card className="px-7 py-6">
          <h2 className="mb-4 text-[18px] font-semibold">Ventes et dépenses par jour</h2>
          <FinanceChart data={series} />
        </Card>

        {/* 4 — Meilleures ventes */}
        <Card className="px-7 py-6">
          <h2 className="mb-4 text-[18px] font-semibold">Meilleures ventes</h2>
          {sellers.length === 0 ? (
            <Empty title="Pas encore de vente" text="Les ventes de la caisse apparaîtront ici." />
          ) : (
            <ol className="space-y-4">
              {sellers.map((s) => (
                <li key={s.name}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-[family-name:var(--font-display)] text-[15px]">{s.name}</span>
                    <span className="num shrink-0 text-[15px] font-medium">{mad(s.revenue)}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${(s.revenue / maxSell) * 100}%` }} />
                    </div>
                    <span className="num w-20 text-right text-[13px] text-muted">{n(s.qty)} vendus</span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

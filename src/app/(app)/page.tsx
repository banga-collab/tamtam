import { Banknote, Boxes, ChevronRight, ReceiptText, ScanBarcode, ShoppingCart, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { NAV } from "@/components/shell/nav";
import { generateRecurringExpenses } from "@/server/recurring";
import { FinanceChart } from "@/components/charts/finance-chart";
import { Card, CardHeader, Empty, Segmented } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { dateLong, isoDate, mad, n, qty } from "@/lib/format";
import { getContext } from "@/server/context";
import { chartWindow, dailyFinance, salesStats, stockOverview, sumFinance, topSellers } from "@/server/dashboard";
import { RANGES, resolveRange } from "@/server/ranges";

export const metadata = { title: "Tableau de bord" };

const BAR = ["bg-accent", "bg-ok", "bg-violet", "bg-sky", "bg-rose"];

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
    { label: "Marchandise utilisée", value: t.material, href: ctx.can("stock") ? "/mouvements?kind=out" : undefined },
    { label: "Pertes et casse", value: t.waste, href: ctx.can("stock") ? "/pertes" : undefined },
    { label: "Charges", value: t.charges, href: ctx.can("finance") ? "/charges" : undefined },
    { label: "Salaires", value: t.salaries, href: ctx.can("payroll") ? "/salaires" : undefined },
  ];

  const spark = series.slice(-10);
  const sparkMax = Math.max(1, ...spark.map((d) => d.sales));
  // Each key figure opens the page that explains it: one day → its tickets, a longer period → the report of that period.
  // Without the access to a page, its card stays a plain figure.
  const oneDay = range.key === "today" || range.key === "yesterday";
  const salesHref = oneDay && ctx.can("sales") ? `/ventes?d=${isoDate(range.from)}` : range.key === "yesterday" ? `/rapports?d1=${isoDate(range.from)}&d2=${isoDate(range.from)}` : `/rapports?p=${range.key}`;
  const tiles: { label: string; value: string; sub: string; icon: LucideIcon; tone: string; href?: string }[] = [
    { label: "Ventes", value: mad(t.sales), sub: range.label, icon: Banknote, tone: "bg-accent-soft text-accent", href: salesHref },
    { label: "Tickets", value: n(stats.tickets), sub: `${mad(stats.avgTicket)} en moyenne`, icon: ReceiptText, tone: "bg-sky-soft text-sky", href: salesHref },
    { label: "Stock", value: mad(stock.value), sub: `${stock.productCount} produits`, icon: Boxes, tone: "bg-violet-soft text-violet", href: ctx.can("stock") ? "/produits" : undefined },
    { label: "À commander", value: n(stock.alerts.length), sub: stock.alerts.length ? "bientôt épuisés" : "rien à racheter", icon: ShoppingCart, tone: "bg-rose-soft text-rose", href: ctx.can("purchases") ? "/commandes" : "#alertes" },
  ];

  return (
    <div className="animate-rise">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-[30px] font-bold leading-[1.1] tracking-[-0.022em] md:text-[34px]">Bonjour, <span className="brand-text">{user.name.split(" ")[0]}</span></h1>
          <p className="mt-1.5 text-[16px] text-muted"><span className="inline-block first-letter:uppercase">{dateLong(new Date())}</span></p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {ctx.can("stock") && <Link href="/scanner" className="flex h-14 items-center gap-2.5 rounded-full bg-night px-6 text-[17px] font-semibold text-white active:opacity-90"><ScanBarcode className="size-6" /> Scanner</Link>}
          <Segmented active={range.key} items={RANGES.map((r) => ({ key: r.key, label: r.label, href: `/?range=${r.key}` }))} />
        </div>
      </div>

      {/* 1 — Le résultat : la grande carte */}
      <section className={cn("relative mb-5 overflow-hidden rounded-[26px] px-7 py-7 text-white shadow-[0_20px_40px_-20px_rgb(240_53_106/0.55)]", gain ? "brand" : "bg-night shadow-[0_20px_40px_-20px_rgb(20_26_43/0.6)]")}>
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="flex items-center gap-2.5 text-[16px] font-semibold">
              <span className="grid size-9 place-items-center rounded-full bg-white/20">{gain ? <TrendingUp className="size-5" /> : <TrendingDown className="size-5" />}</span>
              {gain ? "Vous avez gagné" : "Vous avez perdu"} · {range.label.toLowerCase()}
            </div>
            <div className="num mt-3 font-[family-name:var(--font-display)] text-[52px] font-bold leading-none tracking-[-0.03em]">{mad(Math.abs(t.result))}</div>
            <p className="mt-4 inline-flex min-h-8 items-center gap-2 rounded-full bg-white px-3.5 text-[14px] font-semibold text-ink">
              <span className={cn("size-2 rounded-full", gain ? "bg-ok" : "bg-bad")} />
              {range.key === "today" ? "Journée en cours : le chiffre évolue avec les ventes" : `${mad(t.sales)} de ventes · ${stats.tickets} tickets`}
            </p>
          </div>
          {/* Real sales of the last days, as small bars */}
          <div className="flex h-24 items-end gap-1.5" role="img" aria-label="Ventes des derniers jours">
            {spark.map((d, i) => (
              <span key={i} className="w-3.5 rounded-[5px] bg-white/85" style={{ height: `${Math.max(8, (d.sales / sparkMax) * 100)}%`, opacity: 0.45 + 0.55 * ((i + 1) / spark.length) }} />
            ))}
          </div>
        </div>
      </section>

      {/* Les chiffres clés */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((x) => {
          const body = (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[15px] font-medium text-muted">{x.label}</span>
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", x.tone)}><x.icon className="size-5" strokeWidth={2} /></span>
              </div>
              <div className="num mt-1 whitespace-nowrap font-[family-name:var(--font-display)] text-[22px] font-bold tracking-[-0.02em] xl:text-[26px]">{x.value}</div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-[14px] leading-snug text-muted">{x.sub}{x.href && <ChevronRight className="size-5 shrink-0" aria-hidden />}</div>
            </>
          );
          const box = "block rounded-[var(--radius-card)] bg-surface px-5 py-4 shadow-card";
          return x.href
            ? <Link key={x.label} href={x.href as Route} className={cn(box, "transition-transform hover:bg-subtle/60 active:scale-[0.98] active:bg-fill")}>{body}</Link>
            : <div key={x.label} className={box}>{body}</div>;
        })}
      </div>

      <div className="mb-5 grid gap-5 lg:grid-cols-[1fr_1fr]">
        {/* Le détail du résultat, comme un ticket */}
        <Card className="overflow-hidden">
          <CardHeader className="px-7 pt-6" title={<span className="text-[18px]">D'où vient ce résultat</span>} hint="Ventes moins tout ce que la période a coûté" />
          <dl className="px-7 pb-5 text-[16px]">
            <div className="flex justify-between py-2">
              <dt className="font-medium">Ventes</dt>
              <dd className="num font-semibold">{mad(t.sales)}</dd>
            </div>
            {lines.map((l) => (
              <div key={l.label} className="relative flex min-h-11 items-center justify-between border-t border-dashed border-line py-2 text-ink-2 has-[a:active]:bg-fill">
                <dt>{l.href ? <Link href={l.href as Route} className="after:absolute after:inset-0">{l.label}</Link> : l.label}</dt>
                <dd className="num flex items-center gap-1.5">−{mad(l.value)}{l.href ? <ChevronRight className="size-4 text-muted" aria-hidden /> : null}</dd>
              </div>
            ))}
            <div className="mt-1 flex justify-between border-t-2 border-ink pt-3">
              <dt className="font-semibold">{gain ? "Gain" : "Perte"}</dt>
              <dd className={cn("num font-bold", gain ? "text-ok" : "text-bad")}>{mad(Math.abs(t.result))}</dd>
            </div>
          </dl>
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
                <li key={a.id} className="border-t border-line first:border-0"><Link href={`/produits/${a.id}`} className="-mx-3 flex items-center gap-4 rounded-xl px-3 py-3.5 hover:bg-subtle/60">
                  <span className={cn("size-2.5 shrink-0 rounded-full", a.status === "out" ? "bg-bad" : a.status === "low" ? "bg-[#f59f00]" : "bg-faint")} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-[family-name:var(--font-display)] text-[16px] font-medium">{a.name}</div>
                    <div className="text-[15px] text-muted">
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
          <div className="mt-auto border-t border-line bg-subtle/60 px-7 py-3 text-[15px] text-muted">
            Valeur du stock : <span className="num font-medium text-ink">{mad(stock.value)}</span> · {stock.productCount} produits
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        {/* 3 — Évolution */}
        <Card className="px-7 py-6">
          <h2 className="mb-4 text-[18px] font-semibold">Ventes et dépenses par jour</h2>
          <FinanceChart data={series} />
        </Card>

        {/* 4 — Meilleures ventes */}
        <Card className="px-7 py-6">
          <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-[18px] font-semibold">Meilleures ventes</h2><Link href="/rapports" className="text-[15px] font-semibold text-accent-ink">Par période</Link></div>
          {sellers.length === 0 ? (
            <Empty title="Pas encore de vente" text="Les ventes de la caisse apparaîtront ici." />
          ) : (
            <ol className="space-y-4">
              {sellers.map((s, i) => (
                <li key={s.name}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-[family-name:var(--font-display)] text-[16px]">{s.name}</span>
                    <span className="num shrink-0 text-[16px] font-medium">{mad(s.revenue)}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-fill">
                      <div className={cn("h-full rounded-full", BAR[i % BAR.length])} style={{ width: `${(s.revenue / maxSell) * 100}%` }} />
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

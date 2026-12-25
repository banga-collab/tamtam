import { ArrowDownRight, ArrowUpRight, Boxes, ChevronRight, Download, FileDown } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { FinanceChart } from "@/components/charts/finance-chart";
import { PrintButton } from "@/components/ui/page-form";
import { PeriodBar } from "@/components/ui/period-bar";
import { Card, Empty, PageHeader, buttonCls } from "@/components/ui/primitives";
import { PlaceIcon } from "@/components/ui/stock-visuals";
import { cn } from "@/lib/cn";
import { mad, n, pct } from "@/lib/format";
import { getContext } from "@/server/context";
import { dailyFinance, salesStats, stockOverview, sumFinance, topSellers } from "@/server/dashboard";
import { parsePeriod, periodQuery, previousPeriod, type Period } from "@/server/period";
import { chargeReport } from "@/server/reports";
import { stockByPlace } from "@/server/stock";

export const metadata = { title: "Direction" };

const asRange = (p: Period) => ({ key: "today" as const, label: p.label, from: p.from, to: p.to, ongoing: false });

/** The owner's view: the figures of a period next to the period before. Nothing to type here. */
export default async function DirectionPage({ searchParams }: PageProps<"/direction">) {
  const period = parsePeriod(await searchParams);
  const before = previousPeriod(period);
  const { db, org } = await getContext("direction");

  const [days, prevDays, stats, prevStats, sellers, charges, stock, { places }] = await Promise.all([
    dailyFinance(db, org.id, period.from, period.to), dailyFinance(db, org.id, before.from, before.to),
    salesStats(db, org.id, asRange(period)), salesStats(db, org.id, asRange(before)),
    topSellers(db, org.id, asRange(period), 8), chargeReport(db, org.id, period.d1, period.d2), stockOverview(db, org.id), stockByPlace(db, org.id),
  ]);
  const t = sumFinance(days), p = sumFinance(prevDays);
  const pq = periodQuery(period);

  /** Change against the period before. `goodUp` says whether more is good news. */
  const delta = (now: number, was: number, goodUp: boolean) => {
    if (was === 0) return null;
    const d = ((now - was) / Math.abs(was)) * 100;
    if (Math.abs(d) < 0.5) return { text: "stable", good: true, up: true, flat: true };
    return { text: `${d > 0 ? "+" : "−"}${pct(Math.abs(d), 0)}`, good: d > 0 === goodUp, up: d > 0, flat: false };
  };
  const tiles = [
    { label: "Ventes", value: mad(t.sales), was: mad(p.sales), d: delta(t.sales, p.sales, true) },
    { label: t.result >= 0 ? "Bénéfice" : "Perte", value: mad(Math.abs(t.result)), was: `${p.result >= 0 ? "bénéfice" : "perte"} ${mad(Math.abs(p.result))}`, d: delta(t.result, p.result, true), tone: t.result >= 0 ? "text-ok" : "text-bad" },
    { label: "Tickets", value: n(stats.tickets), was: n(prevStats.tickets), d: delta(stats.tickets, prevStats.tickets, true) },
    { label: "Ticket moyen", value: mad(stats.avgTicket), was: mad(prevStats.avgTicket), d: delta(stats.avgTicket, prevStats.avgTicket, true) },
    { label: "Marchandise utilisée", value: mad(t.material), was: mad(p.material), d: delta(t.material, p.material, false), sub: t.sales > 0 ? `${pct(t.foodCostPct, 0)} des ventes` : undefined },
    { label: "Charges", value: mad(t.charges), was: mad(p.charges), d: delta(t.charges, p.charges, false) },
    { label: "Salaires", value: mad(t.salaries), was: mad(p.salaries), d: delta(t.salaries, p.salaries, false) },
    { label: "Pertes et casse", value: mad(t.waste), was: mad(p.waste), d: delta(t.waste, p.waste, false) },
  ];
  const costs: [string, number][] = [["Marchandise utilisée", t.material], ["Salaires", t.salaries], ["Charges", t.charges], ["Pertes et casse", t.waste]];
  const top = Math.max(1, ...sellers.map((s) => s.revenue));
  const chargeTop = Math.max(1, ...charges.map((c) => c.total));

  return (
    <div className="animate-rise">
      <PageHeader title="Direction" description={`${period.label} · comparé aux ${before.days > 1 ? `${before.days} jours` : "jour"} d'avant`}
        actions={<span className="flex flex-wrap gap-2 print:hidden">
          <Link href="/direction/stock" className={buttonCls("secondary")}><Boxes className="size-4" /> Stock par département</Link>
          <a href={`/rapports/pdf?${pq}`} download className={buttonCls("primary")}><FileDown className="size-4" /> Télécharger le PDF</a>
          <a href={`/rapports/export?type=resultat&${pq}`} download className={buttonCls("secondary")}><Download className="size-4" /> Excel</a>
          <PrintButton />
        </span>} />
      <PeriodBar path="/direction" period={period} />

      <section className={cn("mb-5 rounded-[var(--radius-card)] px-7 py-6 text-white", t.result >= 0 ? "brand" : "bg-night")}>
        <p className="text-[16px] font-semibold">{t.result >= 0 ? "Le restaurant a gagné" : "Le restaurant a perdu"}</p>
        <p className="num mt-1 font-[family-name:var(--font-display)] text-[44px] font-bold leading-none md:text-[56px]">{mad(Math.abs(t.result))}</p>
        <p className="mt-3 text-[16px] font-medium">{mad(t.sales)} de ventes, {mad(t.material + t.waste + t.charges + t.salaries)} de dépenses{t.sales > 0 ? ` · il reste ${pct(t.margin, 0)} des ventes` : ""}</p>
      </section>

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((x) => (
          <Card key={x.label} className="px-5 py-4">
            <p className="truncate text-[14px] text-muted">{x.label}</p>
            <p className={cn("num mt-1 whitespace-nowrap font-[family-name:var(--font-display)] text-[22px] font-bold xl:text-[26px]", x.tone)}>{x.value}</p>
            {x.d ? (
              <p className={cn("mt-1 flex items-center gap-1 text-[14px] font-semibold", x.d.flat ? "text-muted" : x.d.good ? "text-ok" : "text-bad")}>
                {!x.d.flat && (x.d.up ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />)}{x.d.text}
              </p>
            ) : <p className="mt-1 text-[14px] text-muted">pas de comparaison</p>}
            <p className="truncate text-[13px] text-muted">avant : {x.was}</p>
            {x.sub && <p className="truncate text-[13px] text-muted">{x.sub}</p>}
          </Card>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="px-6 py-5 lg:col-span-2">
          <h2 className="mb-4 text-[17px] font-semibold">Ventes et dépenses par jour</h2>
          {period.days > 1 ? <FinanceChart data={days} /> : <p className="text-[15px] text-muted">Choisissez plusieurs jours pour voir l'évolution.</p>}
        </Card>

        <Card className="px-6 py-5">
          <h2 className="mb-1 text-[17px] font-semibold">Où part l'argent</h2>
          <p className="mb-3 text-[14px] text-muted">Pour 100 MAD de ventes</p>
          {t.sales <= 0 ? <Empty title="Aucune vente sur cette période" /> : (
            <ul>
              {costs.map(([l, v]) => (
                <li key={l} className="flex justify-between border-b border-line/70 py-2.5 text-[16px]"><span>{l}</span><span className="num">{n(Math.round((v / t.sales) * 100))} MAD</span></li>
              ))}
              <li className="flex justify-between py-3 text-[16px] font-semibold"><span>{t.result >= 0 ? "Il vous reste" : "Il manque"}</span><span className={cn("num", t.result >= 0 ? "text-ok" : "text-bad")}>{n(Math.round(Math.abs(t.margin)))} MAD</span></li>
            </ul>
          )}
        </Card>

        <Card className="px-6 py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold">Meilleures ventes</h2>
            <Link href={`/rapports?${pq}`} className="text-[15px] font-semibold text-accent-ink">Tout voir</Link>
          </div>
          {sellers.length === 0 ? <Empty title="Aucune vente sur cette période" /> : (
            <ul className="space-y-3">{sellers.map((s) => (
              <li key={s.name}>
                <p className="flex justify-between gap-3 text-[15px]"><span className="min-w-0 truncate">{s.name} <span className="text-muted">· {n(s.qty)} vendus</span></span><span className="num font-semibold">{mad(s.revenue)}</span></p>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-fill"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(3, (s.revenue / top) * 100)}%` }} /></span>
              </li>))}</ul>
          )}
        </Card>

        <Card className="px-6 py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold">Charges payées</h2>
            <Link href="/charges" className="text-[15px] font-semibold text-accent-ink">Détail</Link>
          </div>
          {charges.length === 0 ? <Empty title="Aucune charge sur cette période" /> : (
            <ul className="space-y-3">{charges.slice(0, 8).map((c) => (
              <li key={c.category}>
                <p className="flex justify-between gap-3 text-[15px]"><span className="min-w-0 truncate">{c.category}</span><span className="num font-semibold">{mad(c.total)}</span></p>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-fill"><span className="block h-full rounded-full bg-night" style={{ width: `${Math.max(3, (c.total / chargeTop) * 100)}%` }} /></span>
              </li>))}</ul>
          )}
        </Card>

        <Card className="px-6 py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold">Stock aujourd'hui</h2>
            <Link href={"/direction/stock?vue=produits" as Route} className="text-[15px] font-semibold text-accent-ink">Voir chaque produit</Link>
          </div>
          <ul>
            <li className="flex justify-between border-b border-line/70 py-2.5 text-[16px]"><span>Valeur du stock</span><span className="num font-semibold">{mad(stock.value)}</span></li>
            <li className="flex justify-between border-b border-line/70 py-2.5 text-[16px]"><span>Produits suivis</span><span className="num">{n(stock.productCount)}</span></li>
            <li className="flex justify-between py-2.5 text-[16px]"><span>À commander bientôt</span><span className={cn("num font-semibold", stock.alerts.length > 0 && "text-warn")}>{n(stock.alerts.length)}</span></li>
          </ul>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
            {places.map((l) => (
              <li key={l.id}>
                <Link href={`/direction/stock?d=${l.id}` as Route} className="flex h-full min-h-16 items-center gap-2.5 rounded-xl bg-fill px-3 py-2 active:bg-fill-strong">
                  <PlaceIcon name={l.name} />
                  <span className="min-w-0 flex-1 text-[16px] font-medium leading-tight">{l.name}<span className="num block text-[14px] font-normal text-muted">{l.items.length === 0 ? "Vide" : `${l.items.length} article${l.items.length > 1 ? "s" : ""}`} · {mad(l.value)}</span></span>
                  <ChevronRight className="size-4 text-faint" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

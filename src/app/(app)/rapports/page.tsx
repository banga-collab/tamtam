import { Download, FileDown } from "lucide-react";
import Link from "next/link";
import { PrintButton } from "@/components/ui/page-form";
import { PeriodBar } from "@/components/ui/period-bar";
import { Card, Empty, PageHeader, Stat, buttonCls } from "@/components/ui/primitives";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { mad, n, pct, qty } from "@/lib/format";
import { WASTE_REASON } from "@/lib/labels";
import { getContext } from "@/server/context";
import { dailyFinance, sumFinance } from "@/server/dashboard";
import { parsePeriod, periodQuery } from "@/server/period";
import { chargeReport, dishReport, filterDishes, lossReport, purchaseReport, salaryReport } from "@/server/reports";

export const metadata = { title: "Rapports" };

export default async function ReportsPage({ searchParams }: PageProps<"/rapports">) {
  const sp = await searchParams;
  const period = parsePeriod(sp);
  const cat = typeof sp.cat === "string" && sp.cat ? sp.cat : undefined;
  const q = typeof sp.q === "string" && sp.q.trim() ? sp.q.trim().slice(0, 60) : undefined;
  const { db, org } = await getContext("reports");

  const [days, allDishes, purchases, losses, charges, staff] = await Promise.all([
    dailyFinance(db, org.id, period.from, period.to), dishReport(db, org.id, period.from, period.to),
    purchaseReport(db, org.id, period.from, period.to), lossReport(db, org.id, period.from, period.to),
    chargeReport(db, org.id, period.d1, period.d2), salaryReport(db, org.id, period.from, period.to),
  ]);
  const t = sumFinance(days);
  const families = [...new Set(allDishes.map((d) => d.category))].sort();
  const dishes = filterDishes(allDishes, cat, q);
  const dishQty = dishes.reduce((a, d) => a + d.qty, 0), dishRevenue = dishes.reduce((a, d) => a + d.revenue, 0);
  const chargeTotal = charges.reduce((a, c) => a + c.total, 0), staffTotal = staff.reduce((a, e) => a + e.cost, 0);
  const pq = periodQuery(period);
  const dishMore = `${cat ? `&cat=${encodeURIComponent(cat)}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const lines: [string, number][] = [["Ventes", t.sales], ["Marchandise utilisée", -t.material], ["Pertes et casse", -t.waste], ["Charges", -t.charges], ["Salaires", -t.salaries]];
  const dl = (type: string, label: string, more = "") => (
    <a href={`/rapports/export?type=${type}&${pq}${more}`} className={cn(buttonCls("secondary", "sm"), "print:hidden")} download><Download className="size-4" /> {label}</a>
  );
  const head = (title: string, type: string, more = "") => (
    <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3"><h2 className="text-[17px] font-semibold">{title}</h2>{dl(type, "Excel", more)}</div>
  );

  return (
    <div className="animate-rise">
      <PageHeader title="Rapports" description={period.label} actions={<span className="flex flex-wrap gap-2 print:hidden"><a href={`/rapports/pdf?${pq}${dishMore}`} download className={buttonCls("primary")}><FileDown className="size-4" /> Télécharger le PDF</a><PrintButton /></span>} />
      <PeriodBar path="/rapports" period={period} keep={{ cat, q }} />

      <Card className="mb-5 grid grid-cols-2 gap-5 px-6 py-5 sm:grid-cols-4">
        <Stat label="Ventes" value={mad(t.sales)} />
        <Stat label={t.result >= 0 ? "Bénéfice" : "Perte"} value={mad(Math.abs(t.result))} tone={t.result >= 0 ? "ok" : "bad"} sub={t.sales > 0 ? `${pct(t.margin, 0)} des ventes` : undefined} />
        <Stat label="Coût matière" value={t.sales > 0 ? pct(t.foodCostPct, 0) : "—"} sub="des ventes" />
        <Stat label="Pertes et casse" value={mad(t.waste)} tone={t.waste > 0 ? "warn" : undefined} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Meilleures ventes: by period, by family, by name */}
        <Card className="overflow-hidden lg:col-span-2">
          {head("Meilleures ventes", "plats", dishMore)}
          <form action="/rapports" className="flex flex-wrap items-end gap-3 border-b border-line px-5 py-3 print:hidden">
            {period.key === "custom" ? <><input type="hidden" name="d1" value={period.d1} /><input type="hidden" name="d2" value={period.d2} /></> : <input type="hidden" name="p" value={period.key} />}
            <label className="block text-[14px] text-muted">Famille
              <select name="cat" defaultValue={cat ?? ""} className={cn(inputCls, "mt-1 w-[220px]")}>
                <option value="">Toutes les familles</option>
                {families.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
            <label className="block min-w-[200px] flex-1 text-[14px] text-muted">Produit
              <input name="q" type="search" defaultValue={q ?? ""} placeholder="Nom du plat" className={cn(inputCls, "mt-1")} />
            </label>
            <button type="submit" className={buttonCls("primary")}>Filtrer</button>
            {(cat || q) && <Link href={`/rapports?${pq}`} className={buttonCls("ghost")}>Tout afficher</Link>}
          </form>
          {dishes.length === 0 ? <Empty title={cat || q ? "Aucun plat ne correspond" : "Aucune vente sur cette période"} text={cat || q ? "Changez la famille ou le nom." : undefined} /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[15px]">
                <thead><tr className="border-b border-line text-left text-[13px] text-muted">
                  <th className="w-12 px-5 py-2 font-medium">N°</th><th className="px-2 py-2 font-medium">Plat</th><th className="px-3 py-2 text-right font-medium">Vendus</th><th className="px-3 py-2 text-right font-medium">Ventes</th><th className="px-3 py-2 text-right font-medium">Bénéfice</th><th className="px-5 py-2 text-right font-medium">Marge</th>
                </tr></thead>
                <tbody>{dishes.map((d, i) => (
                  <tr key={d.name} className="border-b border-line/70 last:border-0">
                    <td className="num px-5 py-2.5 text-muted">{i + 1}</td>
                    <td className="px-2 py-2.5">{d.name} <span className="text-[13px] text-muted">· {d.category}</span></td>
                    <td className="num px-3 py-2.5 text-right">{n(d.qty)}</td>
                    <td className="num px-3 py-2.5 text-right font-medium">{mad(d.revenue)}</td>
                    <td className="num px-3 py-2.5 text-right">{d.profit === null ? "—" : mad(d.profit)}</td>
                    <td className={cn("num px-5 py-2.5 text-right font-medium", d.margin === null ? "text-faint" : d.margin < 50 ? "text-bad" : d.margin < 65 ? "text-warn" : "text-ok")}>{d.margin === null ? "—" : pct(d.margin, 0)}</td>
                  </tr>))}</tbody>
                <tfoot><tr className="border-t border-line font-semibold">
                  <td className="px-5 py-3" /><td className="px-2 py-3">Total · {n(dishes.length)} plats</td><td className="num px-3 py-3 text-right">{n(dishQty)}</td><td className="num px-3 py-3 text-right">{mad(dishRevenue)}</td><td /><td />
                </tr></tfoot>
              </table>
            </div>
          )}
          <p className="border-t border-line px-5 py-3 text-[14px] text-muted">Classement par ventes. Le bénéfice est calculé avec la recette et les prix d'achat d'aujourd'hui. « — » : plat sans recette.</p>
        </Card>

        <Card className="overflow-hidden">
          {head("Résultat de la période", "resultat")}
          <ul className="px-5 py-2">
            {lines.map(([l, v]) => <li key={l} className="flex justify-between border-b border-line/70 py-2.5 text-[16px]"><span>{l}</span><span className="num">{mad(v)}</span></li>)}
            <li className="flex justify-between py-3 text-[16px] font-semibold"><span>{t.result >= 0 ? "Bénéfice" : "Perte"}</span><span className={cn("num", t.result >= 0 ? "text-ok" : "text-bad")}>{mad(Math.abs(t.result))}</span></li>
          </ul>
          <p className="border-t border-line px-5 py-3 text-[14px] text-muted">Ici, une charge mensuelle (loyer…) est répartie sur les jours de son mois. Les charges patronales (CNSS) ne sont pas incluses.</p>
        </Card>

        <Card className="overflow-hidden">
          {head("Ventes, ticket par ticket", "ventes")}
          <p className="px-5 py-4 text-[15px] text-muted">Le fichier Excel donne chaque ticket de la période : date, numéro, type, paiement, remise et total.</p>
          <p className="border-t border-line px-5 py-3 text-[15px]">Total des ventes : <span className="num font-semibold">{mad(t.sales)}</span></p>
        </Card>

        <Card className="overflow-hidden">
          {head("Charges par catégorie", "charges")}
          {charges.length === 0 ? <Empty title="Aucune charge sur cette période" /> : (
            <ul>{charges.map((c) => (
              <li key={c.category} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 text-[16px]">
                <span className="min-w-0 truncate">{c.category} <span className="text-[14px] text-muted">· {c.fixed ? "fixe" : "variable"} · {n(c.lines)} {c.lines > 1 ? "dépenses" : "dépense"}</span></span>
                <span className="num font-medium">{mad(c.total)}</span>
              </li>))}
              <li className="flex justify-between px-5 py-3 text-[16px] font-semibold"><span>Total</span><span className="num">{mad(chargeTotal)}</span></li>
            </ul>
          )}
          <p className="border-t border-line px-5 py-3 text-[14px] text-muted">Charges datées dans la période, au montant payé.</p>
        </Card>

        <Card className="overflow-hidden">
          {head("Salaires", "salaires")}
          {staff.length === 0 ? <Empty title="Aucun salaire sur cette période" /> : (
            <ul>{staff.map((e) => (
              <li key={e.name + e.position} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 text-[16px]">
                <span className="min-w-0 truncate">{e.name} <span className="text-[14px] text-muted">· {e.position} · {n(e.days)} {e.days > 1 ? "jours" : "jour"}</span></span>
                <span className="num font-medium">{mad(e.cost)}</span>
              </li>))}
              <li className="flex justify-between px-5 py-3 text-[16px] font-semibold"><span>Total</span><span className="num">{mad(staffTotal)}</span></li>
            </ul>
          )}
          <p className="border-t border-line px-5 py-3 text-[14px] text-muted">Salaire de base pour les jours de la période, plus les journées des extras. Sans primes ni CNSS.</p>
        </Card>

        <Card className="overflow-hidden">
          {head("Achats par fournisseur", "achats")}
          {purchases.length === 0 ? <Empty title="Aucun achat reçu sur cette période" /> : (
            <ul>{purchases.map((p) => (
              <li key={p.supplier} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 text-[16px] last:border-0">
                <span className="min-w-0 truncate">{p.supplier} <span className="text-[14px] text-muted">· {n(p.deliveries)} livraisons</span></span>
                <span className="num font-medium">{mad(p.total)}</span>
              </li>))}</ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          {head("Pertes", "pertes")}
          {losses.length === 0 ? <Empty title="Aucune perte sur cette période" /> : (
            <ul>{losses.slice(0, 12).map((l, i) => (
              <li key={i} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 text-[16px] last:border-0">
                <span className="min-w-0 truncate">{l.name} <span className="text-[14px] text-muted">· {WASTE_REASON[l.reason] ?? l.reason} · {qty(l.qty, l.unit)}</span></span>
                <span className="num font-medium text-bad">{mad(l.loss)}</span>
              </li>))}</ul>
          )}
        </Card>

        <Card className="self-start px-5 py-4 print:hidden">
          <h2 className="text-[17px] font-semibold">Stock</h2>
          <p className="mt-1 text-[15px] text-muted">État d'aujourd'hui, sans lien avec la période.</p>
          <div className="mt-3 flex flex-wrap gap-2">{dl("stock", "État du stock")}{dl("mouvements", "Historique du stock")}</div>
          <p className="mt-3 text-[14px] text-muted">Le bouton « Télécharger le PDF » en haut donne tout le rapport en un seul fichier.</p>
        </Card>
      </div>
    </div>
  );
}

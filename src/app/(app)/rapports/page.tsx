import { Download } from "lucide-react";
import Link from "next/link";
import { PrintButton } from "@/components/ui/page-form";
import { Card, Empty, PageHeader, Stat, buttonCls } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { isoDate, mad, monthLabel, n, pct, qty } from "@/lib/format";
import { WASTE_REASON } from "@/lib/labels";
import { getContext } from "@/server/context";
import { dailyFinance, sumFinance } from "@/server/dashboard";
import { dishReport, lossReport, purchaseReport } from "@/server/reports";

export const metadata = { title: "Rapports" };
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export default async function ReportsPage({ searchParams }: PageProps<"/rapports">) {
  const sp = await searchParams;
  const now = new Date();
  const month = typeof sp.m === "string" && /^\d{4}-\d{2}$/.test(sp.m) ? new Date(Number(sp.m.slice(0, 4)), Number(sp.m.slice(5)) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const prev = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const isCurrent = ym(month) === ym(now);
  const to = isCurrent ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) : next;
  const { db, org } = await getContext("reports");

  const [days, dishes, purchases, losses] = await Promise.all([
    dailyFinance(db, org.id, month, to), dishReport(db, org.id, month, to), purchaseReport(db, org.id, month, to), lossReport(db, org.id, month, to),
  ]);
  const t = sumFinance(days);
  const lines: [string, number][] = [["Ventes", t.sales], ["Marchandise utilisée", -t.material], ["Pertes et casse", -t.waste], ["Charges", -t.charges], ["Salaires", -t.salaries]];
  const dl = (type: string, label: string) => (
    <a href={`/rapports/export?type=${type}&m=${ym(month)}`} className={cn(buttonCls("secondary", "sm"), "print:hidden")} download><Download className="size-3.5" /> {label}</a>
  );
  const head = (title: string, type: string) => (
    <div className="flex items-center justify-between gap-3 border-b border-line bg-subtle/60 px-5 py-2.5"><h2 className="text-[14px] font-medium">{title}</h2>{dl(type, "Excel")}</div>
  );

  return (
    <div className="animate-rise">
      <PageHeader title="Rapports" description={isCurrent ? `${monthLabel(month)} — du 1er à aujourd'hui` : monthLabel(month)}
        actions={<span className="flex flex-wrap items-center gap-2 print:hidden">
          <div className="flex h-11 items-center rounded-lg border border-line bg-surface">
            <Link href={`/rapports?m=${ym(prev)}`} className="grid h-full w-10 place-items-center text-muted hover:text-ink" aria-label="Mois précédent">‹</Link>
            <span className="px-1 text-[14px]">{monthLabel(month)}</span>
            {isoDate(next) <= isoDate(now) ? <Link href={`/rapports?m=${ym(next)}`} className="grid h-full w-10 place-items-center text-muted hover:text-ink" aria-label="Mois suivant">›</Link> : <span className="w-10" />}
          </div>
          <PrintButton />
        </span>} />

      <Card className="mb-5 grid grid-cols-2 gap-5 px-6 py-5 sm:grid-cols-4">
        <Stat label="Ventes" value={mad(t.sales)} />
        <Stat label={t.result >= 0 ? "Bénéfice" : "Perte"} value={mad(Math.abs(t.result))} tone={t.result >= 0 ? "ok" : "bad"} sub={t.sales > 0 ? `${pct(t.margin, 0)} des ventes` : undefined} />
        <Stat label="Coût matière" value={t.sales > 0 ? pct(t.foodCostPct, 0) : "—"} sub="des ventes" />
        <Stat label="Pertes et casse" value={mad(t.waste)} tone={t.waste > 0 ? "warn" : undefined} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          {head("Résultat du mois", "resultat")}
          <ul className="px-5 py-2">
            {lines.map(([l, v]) => <li key={l} className="flex justify-between border-b border-line/70 py-2.5 text-[15px]"><span>{l}</span><span className="num">{mad(v)}</span></li>)}
            <li className="flex justify-between py-3 text-[16px] font-semibold"><span>{t.result >= 0 ? "Bénéfice" : "Perte"}</span><span className={cn("num", t.result >= 0 ? "text-ok" : "text-bad")}>{mad(Math.abs(t.result))}</span></li>
          </ul>
          <p className="border-t border-line px-5 py-3 text-[13.5px] text-muted">Salaires = salaires de base du personnel, répartis sur les jours du mois. Les charges patronales (CNSS) ne sont pas incluses.</p>
        </Card>

        <Card className="overflow-hidden">
          {head("Achats par fournisseur", "achats")}
          {purchases.length === 0 ? <Empty title="Aucun achat reçu ce mois" /> : (
            <ul>{purchases.map((p) => (
              <li key={p.supplier} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 text-[15px] last:border-0">
                <span className="min-w-0 truncate">{p.supplier} <span className="text-[13.5px] text-muted">· {n(p.deliveries)} livraisons</span></span>
                <span className="num font-medium">{mad(p.total)}</span>
              </li>))}</ul>
          )}
        </Card>

        <Card className="overflow-hidden lg:col-span-2">
          {head("Plats vendus et bénéfice", "plats")}
          {dishes.length === 0 ? <Empty title="Aucune vente ce mois" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-[14.5px]">
                <thead><tr className="border-b border-line text-left text-[13px] text-muted">
                  <th className="px-5 py-2 font-medium">Plat</th><th className="px-3 py-2 text-right font-medium">Vendus</th><th className="px-3 py-2 text-right font-medium">Ventes</th><th className="px-3 py-2 text-right font-medium">Bénéfice</th><th className="px-5 py-2 text-right font-medium">Marge</th>
                </tr></thead>
                <tbody>{dishes.map((d) => (
                  <tr key={d.name} className="border-b border-line/70 last:border-0">
                    <td className="px-5 py-2.5">{d.name}</td>
                    <td className="num px-3 py-2.5 text-right">{n(d.qty)}</td>
                    <td className="num px-3 py-2.5 text-right">{mad(d.revenue)}</td>
                    <td className="num px-3 py-2.5 text-right">{d.profit === null ? "—" : mad(d.profit)}</td>
                    <td className={cn("num px-5 py-2.5 text-right font-medium", d.margin === null ? "text-faint" : d.margin < 50 ? "text-bad" : d.margin < 65 ? "text-warn" : "text-ok")}>{d.margin === null ? "—" : pct(d.margin, 0)}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
          <p className="border-t border-line px-5 py-3 text-[13.5px] text-muted">Le bénéfice par plat est calculé avec la recette et les prix d'achat d'aujourd'hui. « — » : plat sans recette.</p>
        </Card>

        <Card className="overflow-hidden">
          {head("Pertes", "pertes")}
          {losses.length === 0 ? <Empty title="Aucune perte ce mois" /> : (
            <ul>{losses.slice(0, 12).map((l, i) => (
              <li key={i} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 text-[15px] last:border-0">
                <span className="min-w-0 truncate">{l.name} <span className="text-[13.5px] text-muted">· {WASTE_REASON[l.reason] ?? l.reason} · {qty(l.qty, l.unit)}</span></span>
                <span className="num font-medium text-bad">{mad(l.loss)}</span>
              </li>))}</ul>
          )}
        </Card>

        <Card className="self-start px-5 py-4 print:hidden">
          <h2 className="text-[15px] font-semibold">Autres exports</h2>
          <p className="mt-1 text-[14px] text-muted">Fichiers qui s'ouvrent dans Excel.</p>
          <div className="mt-3 flex flex-wrap gap-2">{dl("stock", "État du stock")}{dl("mouvements", "Historique du stock")}</div>
          <p className="mt-3 text-[13.5px] text-muted">Pour un PDF : bouton « Imprimer ou PDF », puis « Enregistrer au format PDF ».</p>
        </Card>
      </div>
    </div>
  );
}

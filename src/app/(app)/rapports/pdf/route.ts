import { mad, n, pct, qty } from "@/lib/format";
import { WASTE_REASON } from "@/lib/labels";
import { getContext } from "@/server/context";
import { dailyFinance, salesStats, sumFinance } from "@/server/dashboard";
import { Report, type Cell } from "@/server/pdf";
import { parsePeriod } from "@/server/period";
import { chargeReport, dishReport, filterDishes, lossReport, purchaseReport, salaryReport } from "@/server/reports";

/** The report of a period as a PDF file. Same access rule and same figures as the reports page. */
export async function GET(req: Request) {
  const { db, org, resto } = await getContext("reports");
  const url = new URL(req.url);
  const period = parsePeriod(url.searchParams);
  const cat = url.searchParams.get("cat") || undefined, q = url.searchParams.get("q")?.trim().slice(0, 60) || undefined;

  const [days, allDishes, purchases, losses, charges, staff, stats] = await Promise.all([
    dailyFinance(db, org.id, period.from, period.to), dishReport(db, org.id, period.from, period.to),
    purchaseReport(db, org.id, period.from, period.to), lossReport(db, org.id, period.from, period.to),
    chargeReport(db, org.id, period.d1, period.d2), salaryReport(db, org.id, period.from, period.to),
    salesStats(db, org.id, { key: "today", label: period.label, from: period.from, to: period.to, ongoing: false }),
  ]);
  const t = sumFinance(days);
  const dishes = filterDishes(allDishes, cat, q);

  // The logo is a public file of the site: ask the site for it. Without it the report is still complete.
  let logo: Uint8Array | null = null;
  try { const r = await fetch(new URL("/logo-tamtam.png", url.origin)); if (r.ok) logo = new Uint8Array(await r.arrayBuffer()); } catch { logo = null; }

  const made = new Date().toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Casablanca" });
  const doc = await Report.create({ footer: `${org.productName} - ${resto.name} - fait le ${made}${org.isDemo ? " - données de démonstration" : ""}`, logoPng: logo });
  const fr = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  doc.header(resto.name, "Rapport d'activité", period.d1 === period.d2 ? fr(period.d1) : `Du ${fr(period.d1)} au ${fr(period.d2)}`);

  doc.tiles([
    { label: "Ventes", value: mad(t.sales), sub: `${n(stats.tickets)} tickets` },
    { label: t.result >= 0 ? "Bénéfice" : "Perte", value: mad(Math.abs(t.result)), tone: t.result >= 0 ? "ok" : "bad", sub: t.sales > 0 ? `${pct(t.margin, 0)} des ventes` : undefined },
    { label: "Ticket moyen", value: mad(stats.avgTicket) },
    { label: "Coût matière", value: t.sales > 0 ? pct(t.foodCostPct, 0) : "-", sub: "des ventes" },
  ]);

  doc.section("Résultat de la période", "Une charge mensuelle (loyer...) est répartie sur les jours de son mois. Charges patronales (CNSS) non comprises.");
  doc.table([{ label: "Poste", width: 6 }, { label: "Montant", width: 3, align: "right" }, { label: "Part des ventes", width: 3, align: "right" }], [
    ["Ventes", mad(t.sales), t.sales > 0 ? "100 %" : "-"],
    ...([["Marchandise utilisée", t.material], ["Pertes et casse", t.waste], ["Charges", t.charges], ["Salaires", t.salaries]] as [string, number][])
      .map(([l, v]): Cell[] => [l, mad(-v), t.sales > 0 ? pct((v / t.sales) * 100, 0) : "-"]),
  ], [t.result >= 0 ? "Bénéfice" : "Perte", { text: mad(Math.abs(t.result)), tone: t.result >= 0 ? "ok" : "bad" }, t.sales > 0 ? pct(t.margin, 0) : "-"]);

  const filter = [cat && `famille « ${cat} »`, q && `nom contenant « ${q} »`].filter(Boolean).join(", ");
  doc.section("Meilleures ventes", `Classement par ventes${filter ? ` - ${filter}` : ""}. Bénéfice calculé avec la recette et les prix d'achat d'aujourd'hui.`);
  doc.table(
    [{ label: "N°", width: 1 }, { label: "Plat", width: 6 }, { label: "Famille", width: 3.4 }, { label: "Vendus", width: 1.8, align: "right" }, { label: "Ventes", width: 2.8, align: "right" }, { label: "Bénéfice", width: 2.8, align: "right" }, { label: "Marge", width: 1.7, align: "right" }],
    dishes.map((d, i): Cell[] => [String(i + 1), d.name, { text: d.category, tone: "muted" }, n(d.qty), mad(d.revenue), d.profit === null ? "-" : mad(d.profit),
      d.margin === null ? "-" : { text: pct(d.margin, 0), tone: d.margin < 50 ? "bad" : d.margin >= 65 ? "ok" : undefined }]),
    dishes.length ? ["", `Total - ${n(dishes.length)} plats`, "", n(dishes.reduce((a, d) => a + d.qty, 0)), mad(dishes.reduce((a, d) => a + d.revenue, 0)), "", ""] : undefined,
  );

  doc.section("Charges par catégorie", "Charges datées dans la période, au montant payé.");
  doc.table([{ label: "Catégorie", width: 6 }, { label: "Type", width: 2.5 }, { label: "Dépenses", width: 2, align: "right" }, { label: "Montant", width: 3, align: "right" }],
    charges.map((c): Cell[] => [c.category, { text: c.fixed ? "Fixe" : "Variable", tone: "muted" }, n(c.lines), mad(c.total)]),
    charges.length ? ["Total", "", n(charges.reduce((a, c) => a + c.lines, 0)), mad(charges.reduce((a, c) => a + c.total, 0))] : undefined);

  doc.section("Salaires", "Salaire de base pour les jours de la période, plus les journées des extras. Sans primes ni CNSS.");
  doc.table([{ label: "Personne", width: 5 }, { label: "Poste", width: 4 }, { label: "Jours", width: 1.6, align: "right" }, { label: "Coût", width: 3, align: "right" }],
    staff.map((e): Cell[] => [e.name, { text: e.position, tone: "muted" }, n(e.days), mad(e.cost)]),
    staff.length ? ["Total", "", "", mad(staff.reduce((a, e) => a + e.cost, 0))] : undefined);

  doc.section("Achats par fournisseur");
  doc.table([{ label: "Fournisseur", width: 7 }, { label: "Livraisons", width: 2.5, align: "right" }, { label: "Total", width: 3, align: "right" }],
    purchases.map((p): Cell[] => [p.supplier, n(p.deliveries), mad(p.total)]),
    purchases.length ? ["Total", "", mad(purchases.reduce((a, p) => a + p.total, 0))] : undefined);

  doc.section("Pertes");
  doc.table([{ label: "Produit", width: 5 }, { label: "Raison", width: 4 }, { label: "Quantité", width: 2.4, align: "right" }, { label: "Coût", width: 2.6, align: "right" }],
    losses.map((l): Cell[] => [l.name, { text: WASTE_REASON[l.reason] ?? l.reason, tone: "muted" }, qty(l.qty, l.unit), { text: mad(l.loss), tone: "bad" }]),
    losses.length ? ["Total", "", "", mad(losses.reduce((a, l) => a + l.loss, 0))] : undefined);

  const bytes = await doc.save();
  const tag = period.d1 === period.d2 ? period.d1 : `${period.d1}_${period.d2}`;
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="rapport-${tag}.pdf"`, "Cache-Control": "no-store" },
  });
}

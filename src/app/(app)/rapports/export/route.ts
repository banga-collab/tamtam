import { displayUnit } from "@/domain/stock-ops";
import { WASTE_REASON } from "@/lib/labels";
import { getContext } from "@/server/context";
import { dailyFinance } from "@/server/dashboard";
import { parsePeriod } from "@/server/period";
import { chargeLines, dishReport, filterDishes, lossReport, purchaseReport, salaryReport, saleLines, toCsv } from "@/server/reports";
import { listMovements, listProducts, MOVEMENT_LABEL } from "@/server/stock";

/** Excel exports of the reports. Same access rule as the reports page. */
export async function GET(req: Request) {
  const { db, org } = await getContext("reports");
  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "";
  const m = url.searchParams.get("m") ?? "";
  // Old links give a month (?m=2026-12); the reports page gives a period (?p= or ?d1=&d2=).
  const period = /^\d{4}-\d{2}$/.test(m)
    ? parsePeriod(new URLSearchParams({ d1: `${m}-01`, d2: `${m}-${new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate()}` }))
    : parsePeriod(url.searchParams);
  const month = period.from, to = period.to;
  const tag = period.d1 === period.d2 ? period.d1 : `${period.d1}_${period.d2}`;
  const cat = url.searchParams.get("cat") || undefined, q = url.searchParams.get("q") || undefined;
  const PAY: Record<string, string> = { CASH: "Espèces", CARD: "Carte", TRANSFER: "Virement", CHEQUE: "Chèque", MOBILE: "Mobile" };

  let csv: string;
  if (type === "resultat") {
    const days = await dailyFinance(db, org.id, month, to);
    csv = toCsv(["Jour", "Ventes", "Marchandise utilisée", "Pertes", "Charges", "Salaires", "Résultat"], days.map((d) => [d.day, d.sales, d.material, d.waste, d.charges, d.salaries, d.result]));
  } else if (type === "plats") {
    csv = toCsv(["Plat", "Famille", "Quantité vendue", "Ventes", "Coût matière", "Bénéfice", "Marge %"], filterDishes(await dishReport(db, org.id, month, to), cat, q).map((d) => [d.name, d.category, d.qty, d.revenue, d.cost, d.profit, d.margin]));
  } else if (type === "achats") {
    csv = toCsv(["Fournisseur", "Livraisons", "Total"], (await purchaseReport(db, org.id, month, to)).map((p) => [p.supplier, p.deliveries, p.total]));
  } else if (type === "pertes") {
    csv = toCsv(["Produit", "Raison", "Quantité", "Unité", "Coût"], (await lossReport(db, org.id, month, to)).map((l) => [l.name, WASTE_REASON[l.reason] ?? l.reason, l.qty, l.unit, l.loss]));
  } else if (type === "charges") {
    csv = toCsv(["Date", "Libellé", "Catégorie", "Type", "Montant", "Paiement"], (await chargeLines(db, org.id, period.d1, period.d2)).map((c) => [c.day, c.label, c.category, c.fixed ? "Fixe" : "Variable", c.amount, PAY[c.pay] ?? c.pay]));
  } else if (type === "salaires") {
    csv = toCsv(["Personne", "Poste", "Type de paie", "Salaire de base", "Jours comptés", "Coût sur la période"], (await salaryReport(db, org.id, month, to)).map((e) => [e.name, e.position, e.monthly ? "Au mois" : "À la journée", e.base, e.days, e.cost]));
  } else if (type === "ventes") {
    csv = toCsv(["Date et heure", "Ticket", "Type", "Paiement", "Articles", "Remise", "Total"], (await saleLines(db, org.id, month, to)).map((v) => [v.at, v.no === null ? "" : String(v.no), v.type === "EMPORTER" ? "À emporter" : v.type === "SUR_PLACE" ? "Sur place" : v.type ?? "", PAY[v.pay ?? ""] ?? v.pay ?? "", v.items, v.discount, v.total]));
  } else if (type === "stock") {
    csv = toCsv(["Produit", "Famille", "Quantité", "Unité", "Seuil d'alerte", "Valeur", "Fournisseur"], (await listProducts(db, org.id)).map((p) => {
      const du = displayUnit(p.unit);
      return [p.name, p.category, p.quantity / du.factor, du.label, p.minStock / du.factor, p.value, p.supplier ?? ""];
    }));
  } else if (type === "mouvements") {
    const { rows } = await listMovements(db, org.id, { limit: 5000 });
    csv = toCsv(["Date", "Produit", "Type", "Quantité", "Unité", "Valeur", "Remarque", "Par"], rows.map((x) => [x.at.toLocaleString("fr-FR"), x.product, MOVEMENT_LABEL[x.type]?.label ?? x.type, x.quantity, x.unit, x.totalCost, x.notes ?? x.reference ?? "", x.user ?? ""]));
  } else {
    return new Response("Export inconnu", { status: 400 });
  }
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${type}-${type === "stock" || type === "mouvements" ? "actuel" : tag}.csv"`, "Cache-Control": "no-store" },
  });
}

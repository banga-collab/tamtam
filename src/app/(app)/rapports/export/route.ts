import { displayUnit } from "@/domain/stock-ops";
import { WASTE_REASON } from "@/lib/labels";
import { getContext } from "@/server/context";
import { dailyFinance } from "@/server/dashboard";
import { dishReport, lossReport, purchaseReport, toCsv } from "@/server/reports";
import { listMovements, listProducts, MOVEMENT_LABEL } from "@/server/stock";

/** Excel exports of the reports. Same access rule as the reports page. */
export async function GET(req: Request) {
  const { db, org } = await getContext("reports");
  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "";
  const m = url.searchParams.get("m") ?? "";
  const now = new Date();
  const month = /^\d{4}-\d{2}$/.test(m) ? new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const to = next > now ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) : next;
  const tag = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;

  let csv: string;
  if (type === "resultat") {
    const days = await dailyFinance(db, org.id, month, to);
    csv = toCsv(["Jour", "Ventes", "Marchandise utilisée", "Pertes", "Charges", "Salaires", "Résultat"], days.map((d) => [d.day, d.sales, d.material, d.waste, d.charges, d.salaries, d.result]));
  } else if (type === "plats") {
    csv = toCsv(["Plat", "Famille", "Quantité vendue", "Ventes", "Coût matière", "Bénéfice", "Marge %"], (await dishReport(db, org.id, month, to)).map((d) => [d.name, d.category, d.qty, d.revenue, d.cost, d.profit, d.margin]));
  } else if (type === "achats") {
    csv = toCsv(["Fournisseur", "Livraisons", "Total"], (await purchaseReport(db, org.id, month, to)).map((p) => [p.supplier, p.deliveries, p.total]));
  } else if (type === "pertes") {
    csv = toCsv(["Produit", "Raison", "Quantité", "Unité", "Coût"], (await lossReport(db, org.id, month, to)).map((l) => [l.name, WASTE_REASON[l.reason] ?? l.reason, l.qty, l.unit, l.loss]));
  } else if (type === "stock") {
    csv = toCsv(["Produit", "Famille", "Quantité", "Unité", "Seuil d'alerte", "Valeur", "Fournisseur"], (await listProducts(db, org.id)).map((p) => {
      const du = displayUnit(p.unit);
      return [p.name, p.category, Math.max(0, p.quantity) / du.factor, du.label, p.minStock / du.factor, p.value, p.supplier ?? ""];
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

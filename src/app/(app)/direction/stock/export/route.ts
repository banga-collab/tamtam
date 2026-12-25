import { displayUnit } from "@/domain/stock-ops";
import { getContext } from "@/server/context";
import { toCsv } from "@/server/reports";
import { stockByPlace } from "@/server/stock";

/** One line per product, one column per department. */
export async function GET() {
  const { db, org } = await getContext("direction");
  const { places, products } = await stockByPlace(db, org.id);
  const csv = toCsv(["Produit", "Famille", "Unité", "Total", ...places.map((p) => p.name), "Valeur"], products.map((p) => {
    const u = displayUnit(p.unit);
    return [p.name, p.category, u.label, p.quantity / u.factor, ...places.map((l) => (l.items.find((i) => i.product.id === p.id)?.quantity ?? 0) / u.factor), p.value];
  }));
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="stock-par-departement.csv"', "Cache-Control": "no-store" } });
}

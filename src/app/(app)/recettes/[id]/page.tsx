import { and, asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PageForm } from "@/components/ui/page-form";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge, Card, PageHeader, Stat } from "@/components/ui/primitives";
import { products, recipes, units } from "@/db/schema";
import { loadBook } from "@/domain/operations";
import { costPerPortion } from "@/domain/recipes";
import { mad, pct } from "@/lib/format";
import { getContext } from "@/server/context";
import { listMenu } from "@/server/menu";
import { saveRecipeLines, toggleMenuItem } from "../actions";
import { EditMenuItem } from "../recipe-ui";
import { DishPhoto } from "../photo-ui";

export const metadata = { title: "Recette" };

export default async function RecipePage({ params }: PageProps<"/recettes/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { db, org } = await getContext("recipes");
  const menu = await listMenu(db, org.id);
  const r = menu.find((m) => m.recipeId === id);
  if (!r) notFound();
  const b = await loadBook(db, org.id);
  const def = b.book.get(id);
  const prods = await db.select({ id: products.id, name: products.name, unit: units.code, cost: products.avgCost })
    .from(products).innerJoin(units, eq(units.id, products.stockUnitId))
    .where(and(eq(products.organizationId, org.id), eq(products.isActive, true))).orderBy(asc(products.name));
  const subs = (await db.select({ id: recipes.id, name: recipes.name, isSub: recipes.isSubRecipe }).from(recipes).where(eq(recipes.organizationId, org.id)).orderBy(asc(recipes.name)))
    .filter((x) => x.isSub && x.id !== id);
  const unitOf = (ref: string) => (ref.startsWith("p:") ? prods.find((p) => p.id === ref.slice(2))?.unit ?? "" : "portion");
  const lineCost = (l: { productId?: string; subRecipeId?: string; quantity: number; wastePercent?: number }) => {
    const gross = l.quantity * (1 + (l.wastePercent ?? 0) / 100);
    if (l.productId) return gross * (b.unitCosts.get(l.productId) ?? 0);
    try { return gross * costPerPortion(b.book, l.subRecipeId!, b.unitCosts); } catch { return 0; }
  };
  const existing = (def?.lines ?? []).map((l) => ({ ref: l.productId ? `p:${l.productId}` : `r:${l.subRecipeId}`, ...l }));
  const rows = [...existing, ...Array.from({ length: 4 }, () => null)];
  const options = (
    <>
      <option value="">— Choisir un ingrédient —</option>
      <optgroup label="Produits du stock">{prods.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name} ({p.unit})</option>)}</optgroup>
      {subs.length > 0 && <optgroup label="Préparations">{subs.map((s) => <option key={s.id} value={`r:${s.id}`}>{s.name} (portion)</option>)}</optgroup>}
    </>
  );

  return (
    <div className="animate-rise">
      <Link href="/recettes" className="mb-4 inline-flex h-11 items-center gap-1.5 text-[14px] text-muted hover:text-ink"><ArrowLeft className="size-4" /> Retour aux recettes</Link>
      <PageHeader
        title={r.name}
        description={r.isSub ? "Préparation utilisée dans d'autres recettes" : <>{r.category}{!r.isActive && <Badge className="ml-2">Retiré de la carte</Badge>}</>}
        actions={<><EditMenuItem r={{ recipeId: id, name: r.name, menuCategory: r.category, sellingPrice: String(r.price).replace(".", ","), isSub: r.isSub, description: r.description }} />{!r.isSub && <ActionButton action={toggleMenuItem.bind(null, id)} label={r.isActive ? "Retirer de la carte" : "Remettre à la carte"} confirm={r.isActive ? "Retirer ce plat ?" : undefined} variant="ghost" size="md" />}</>}
      />

      {!r.isSub && r.menuItemId && <DishPhoto recipeId={id} src={r.photoAt ? `/photo/${r.menuItemId}?v=${r.photoAt.getTime()}` : null} description={r.description} />}
      <Card className="mb-5 grid grid-cols-2 gap-5 px-6 py-5 sm:grid-cols-4">
        {!r.isSub && <Stat label="Prix de vente" value={mad(r.price, { decimals: true })} />}
        <Stat label="Coût d'une portion" value={r.cost !== null ? mad(r.cost, { decimals: true }) : "—"} />
        {!r.isSub && <Stat label="Bénéfice par portion" value={r.cost !== null ? mad(r.price - r.cost, { decimals: true }) : "—"} />}
        {!r.isSub && <Stat label="Marge" value={r.margin !== null ? pct(r.margin, 0) : "—"} tone={r.margin === null ? undefined : r.margin < 50 ? "bad" : r.margin < 65 ? "warn" : "ok"} />}
      </Card>

      <PageForm action={saveRecipeLines} submit="Enregistrer la recette" hidden={{ recipeId: id }}>
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle/60 px-5 py-3">
            <h2 className="text-[15px] font-medium">Ingrédients</h2>
            <label className="flex items-center gap-2 text-[14px] text-ink-2">Cette recette donne
              <input name="yieldQuantity" defaultValue={String(def?.yieldQuantity ?? 1).replace(".", ",")} inputMode="decimal" className={cn(inputCls, "num w-20 text-right")} /> portions
            </label>
          </div>
          <ul>
            {rows.map((l, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/70 px-5 py-2.5 last:border-0">
                <select name={`ref_${i}`} defaultValue={l?.ref ?? ""} aria-label="Ingrédient" className={cn(inputCls, "min-w-0 flex-1 basis-56")}>{options}</select>
                <label className="flex items-center gap-2 text-[13.5px] text-muted">Quantité
                  <input name={`qty_${i}`} defaultValue={l ? String(l.quantity).replace(".", ",") : ""} placeholder="0" inputMode="decimal" className={cn(inputCls, "num w-24 text-right")} />
                  <span className="w-12">{l ? unitOf(l.ref) : ""}</span>
                </label>
                <label className="flex items-center gap-2 text-[13.5px] text-muted">Perte %
                  <input name={`waste_${i}`} defaultValue={l?.wastePercent ? String(l.wastePercent).replace(".", ",") : ""} placeholder="0" inputMode="decimal" className={cn(inputCls, "num w-16 text-right")} />
                </label>
                <span className="num w-24 text-right text-[14px] text-ink-2">{l ? mad(lineCost(l) / (def?.yieldQuantity || 1), { decimals: true }) : ""}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-5 py-3 text-[13.5px] text-muted">
            Quantités en g, ml ou pièces, pour toute la recette. Mettez 0 pour enlever un ingrédient. Enregistrez pour obtenir de nouvelles lignes vides.
            Les ventes déjà enregistrées gardent l'ancienne recette.
          </p>
        </Card>
      </PageForm>
    </div>
  );
}

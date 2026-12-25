import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { toSVG } from "bwip-js/node";
import { PrintButton } from "@/components/ui/page-form";
import { PageHeader } from "@/components/ui/primitives";
import { inputCls } from "@/components/ui/styles";
import { categories, locations, products } from "@/db/schema";
import { placeTag, productTag } from "@/lib/tags";
import { getContext } from "@/server/context";

export const metadata = { title: "Étiquettes" };

/** Code 128: read by every laser or camera scanner. */
const bars = (text: string) => toSVG({ bcid: "code128", text, height: 12, includetext: false, paddingwidth: 4 });

function Label({ kind, name, sub, code, big }: { kind: string; name: string; sub?: string; code: string; big?: boolean }) {
  return (
    <div className="flex break-inside-avoid flex-col items-center rounded-xl border border-line-strong bg-white px-3 py-2.5 text-center text-black print:rounded-none print:border-black/40">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-black/60">{kind}</p>
      <p className={big ? "text-[22px] font-bold leading-tight" : "line-clamp-2 text-[14px] font-semibold leading-tight"}>{name}</p>
      {sub && <p className="text-[11px] text-black/60">{sub}</p>}
      <div className={big ? "mt-1.5 w-full [&>svg]:mx-auto [&>svg]:h-[20mm] [&>svg]:max-w-full" : "mt-1.5 w-full [&>svg]:mx-auto [&>svg]:h-[13mm] [&>svg]:max-w-full"} dangerouslySetInnerHTML={{ __html: bars(code) }} />
      <p className="mt-0.5 font-mono text-[11px] tracking-[0.12em]">{code}</p>
    </div>
  );
}

export default async function LabelsPage({ searchParams }: PageProps<"/etiquettes">) {
  const { db, org } = await getContext("stock");
  const sp = await searchParams;
  const show = typeof sp.f === "string" ? sp.f : "all";
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase().slice(0, 60) : "";

  const [places, cats, prods] = await Promise.all([
    db.select({ id: locations.id, name: locations.name }).from(locations).where(and(eq(locations.organizationId, org.id), eq(locations.isActive, true))).orderBy(asc(locations.name)),
    db.select({ id: categories.id, name: categories.name }).from(categories).where(eq(categories.organizationId, org.id)).orderBy(asc(categories.name)),
    db.select({ id: products.id, name: products.name, pack: products.purchaseUnitLabel, cat: products.categoryId }).from(products)
      .where(and(eq(products.organizationId, org.id), eq(products.isActive, true))).orderBy(asc(products.name)),
  ]);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const withPlaces = show === "all" || show === "places";
  const list = show === "places" ? [] : prods.filter((p) => (show === "all" || show === "products" || p.cat === show) && (!q || p.name.toLowerCase().includes(q)));

  return (
    <>
      <Link href="/produits" className="mb-3 inline-flex h-11 items-center gap-1.5 text-[15px] text-muted hover:text-ink print:hidden"><ArrowLeft className="size-4" /> Retour au stock</Link>
      <div className="print:hidden">
        <PageHeader title="Étiquettes code-barres" description="Une étiquette par produit et par lieu. Imprimez, collez, puis scannez." actions={<>
          <a href={`/etiquettes/planche?f=${encodeURIComponent(show)}${q ? `&q=${encodeURIComponent(q)}` : ""}`} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full bg-night px-5 text-[15px] font-semibold text-white active:opacity-90">Planche A4 · 65 étiquettes</a>
          <PrintButton label="Imprimer en grand" />
        </>} />
        <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl bg-surface p-4 shadow-card">
          <label className="min-w-0 flex-1 basis-56 text-[14px] font-medium text-ink-2">Quelles étiquettes ?
            <select name="f" defaultValue={show} className={`${inputCls} mt-1`}>
              <option value="all">Tous les lieux et tous les produits</option>
              <option value="places">Les lieux seulement</option>
              <option value="products">Les produits seulement</option>
              {cats.map((c) => <option key={c.id} value={c.id}>Produits · {c.name}</option>)}
            </select>
          </label>
          <label className="min-w-0 flex-1 basis-56 text-[14px] font-medium text-ink-2">Nom du produit (facultatif)
            <input name="q" defaultValue={q} placeholder="Ex. poulet" className={`${inputCls} mt-1`} />
          </label>
          <button type="submit" className="h-11 rounded-full bg-night px-6 text-[15px] font-semibold text-white active:opacity-90">Afficher</button>
        </form>
        <ol className="mb-5 list-decimal space-y-1 rounded-2xl bg-accent-soft px-9 py-4 text-[15px] text-ink">
          <li>Collez l'étiquette de chaque <b>lieu</b> sur sa porte : chambre froide, congélateur, cuisine…</li>
          <li>Collez l'étiquette de chaque <b>produit</b> sur son bac ou son étagère.</li>
          <li>Dans « Scanner », scannez le lieu de départ, le lieu d'arrivée, puis les produits déplacés.</li>
          <li>Planche de 65 étiquettes autocollantes (38 × 21,2 mm) : imprimez le PDF à <b>100 %</b>, sans « ajuster à la page ».</li>
        </ol>
      </div>

      {withPlaces && (
        <section className="mb-6">
          <h2 className="mb-2 text-[17px] font-semibold print:hidden">Lieux · {places.length}</h2>
          {places.length === 0 ? <p className="text-[15px] text-muted">Aucun lieu de stockage.</p> : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 print:grid-cols-2 print:gap-[4mm]">
              {places.map((p) => <Label key={p.id} kind="Lieu de stockage" name={p.name} code={placeTag(p.id)} big />)}
            </div>
          )}
        </section>
      )}
      {show !== "places" && (
        <section className="print:break-before-page">
          <h2 className="mb-2 text-[17px] font-semibold print:hidden">Produits · {list.length}</h2>
          {list.length === 0 ? <p className="text-[15px] text-muted">Aucun produit ne correspond.</p> : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 print:grid-cols-3 print:gap-[3mm]">
              {list.map((p) => <Label key={p.id} kind={catName.get(p.cat) ?? "Produit"} name={p.name} sub={p.pack} code={productTag(p.id)} />)}
            </div>
          )}
        </section>
      )}
    </>
  );
}

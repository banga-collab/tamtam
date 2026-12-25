import { ArrowLeft, Printer } from "lucide-react";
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
const bars = (text: string) => toSVG({ bcid: "code128", text, height: 12, includetext: false, paddingwidth: 4 }).replace("<svg ", '<svg preserveAspectRatio="none" ');

function Label({ kind, name, sub, code, big }: { kind?: string; name: string; sub?: string; code: string; big?: boolean }) {
  return (
    <div className="flex break-inside-avoid flex-col items-center rounded-xl border border-line-strong bg-white px-3 py-2.5 text-center text-black print:rounded-none print:border-black/40">
      {kind && <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-black/60">{kind}</p>}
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
  const withPlaces = show === "all" || show === "places";
  const list = show === "places" ? [] : prods.filter((p) => (show === "all" || show === "products" || p.cat === show) && (!q || p.name.toLowerCase().includes(q)));

  const sheet = [
    ...(withPlaces ? places.map((p) => ({ code: placeTag(p.id), name: p.name, dept: true })) : []),
    ...list.map((p) => ({ code: productTag(p.id), name: p.name, dept: false })),
  ];
  const pages = Math.ceil(sheet.length / 65);
  const sample = sheet.find((l) => !l.dept) ?? sheet[0];
  const pdf = `/etiquettes/planche?f=${encodeURIComponent(show)}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <>
      <div className="print:hidden">
        <PageHeader title="Étiquettes" description="Choisissez, vérifiez l'aperçu, imprimez."
          actions={<Link href="/produits" className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-5 text-[15px] font-semibold active:bg-subtle"><ArrowLeft className="size-4" /> Retour au stock</Link>} />
        <div className="grid gap-4 md:grid-cols-[1fr_325px]">
          <div className="space-y-4">
            <form className="space-y-3 rounded-2xl bg-surface p-4 shadow-card">
              <label className="block text-[15px] font-medium text-ink-2">Quelles étiquettes ?
                <select name="f" defaultValue={show} className={`${inputCls} mt-1`}>
                  <option value="all">Tout : départements et articles</option>
                  <option value="places">Les départements seulement</option>
                  <option value="products">Les articles seulement</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>Articles · {c.name}</option>)}
                </select>
              </label>
              <div className="flex items-end gap-2">
                <label className="min-w-0 flex-1 text-[15px] font-medium text-ink-2">Nom de l'article (facultatif)
                  <input name="q" defaultValue={q} placeholder="Ex. poulet" className={`${inputCls} mt-1`} />
                </label>
                <button type="submit" className="h-11 shrink-0 rounded-full bg-fill px-5 text-[15px] font-semibold active:bg-fill-strong">Voir l'aperçu</button>
              </div>
            </form>
            {sample && (
              <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-surface p-4 shadow-card">
                <div className="flex aspect-[38/21.2] w-56 flex-col items-center justify-center rounded-lg border border-line-strong bg-white px-2 text-center text-black">
                  <div className="w-full [&>svg]:mx-auto [&>svg]:h-12 [&>svg]:w-[80%]" dangerouslySetInnerHTML={{ __html: bars(sample.code) }} />
                  {sample.dept && <p className="text-[10px] uppercase">Département</p>}
                  <p className="mt-1 line-clamp-2 text-[15px] font-bold leading-tight">{sample.name}</p>
                  <p className="text-[10px]">{sample.code}</p>
                </div>
                <p className="min-w-0 flex-1 basis-40 text-[15px] leading-snug text-muted"><b className="block text-[16px] text-ink">Une étiquette, agrandie</b>Taille réelle : 38 × 21,2 mm. Collez celle de l'article sur son bac, celle du département sur sa porte.</p>
              </div>
            )}
            <div className="grid gap-2.5 sm:grid-cols-[2fr_1fr] [&_button]:h-16 [&_button]:w-full [&_button]:text-[16px]">
              {sheet.length > 0 && <a href={pdf} target="_blank" rel="noreferrer" className="flex h-16 items-center justify-center gap-2.5 rounded-2xl bg-accent px-5 text-[18px] font-bold text-white active:opacity-90"><Printer className="size-6" /> Planche A4 · {pages} feuille{pages > 1 ? "s" : ""}</a>}
              {sheet.length > 0 && <PrintButton label="Imprimer en grand" />}
            </div>
            <p className="text-[15px] text-muted">Dans la fenêtre d'impression, gardez l'échelle à <b className="text-ink">100 %</b>.</p>
          </div>
          <figure className="rounded-2xl bg-surface p-4 shadow-card">
            <figcaption className="mb-2 flex items-baseline justify-between gap-2"><b className="text-[16px]">Aperçu de la feuille</b><span className="text-[14px] text-muted">{sheet.length} étiquette{sheet.length > 1 ? "s" : ""}{pages > 1 ? ` · feuille 1 sur ${pages}` : ""}</span></figcaption>
            {sheet.length === 0 ? <p className="py-10 text-center text-[16px] text-muted">Aucun article ne correspond.</p> : (
              // The same grid as the PDF: 5 × 13 labels, with the sheet's own margins.
              <div role="img" aria-label={`Feuille A4 avec ${Math.min(65, sheet.length)} étiquettes`} className="relative aspect-[210/297] w-full rounded border border-line-strong bg-white text-black">
                <div className="absolute grid grid-cols-5" style={{ left: "4.76%", top: "3.47%", width: "90.48%", height: "92.8%", gridTemplateRows: "repeat(13, 1fr)" }}>
                  {Array.from({ length: 65 }, (_, i) => sheet[i]).map((l, i) => (
                    <div key={i} className="flex min-w-0 flex-col items-center justify-center overflow-hidden border border-line/80">
                      {l && <><div className="w-[78%] [&>svg]:h-3 [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: bars(l.code) }} /><span className="w-full truncate px-0.5 text-center text-[6px] font-bold leading-[1.3]">{l.name}</span></>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </figure>
        </div>
      </div>

      {/* Only on paper: the large labels of « Imprimer en grand ». */}
      <div className="hidden print:block">
      {withPlaces && (
        <section className="mb-6">
          <h2 className="mb-2 text-[17px] font-semibold print:hidden">Départements · {places.length}</h2>
          {places.length === 0 ? <p className="text-[15px] text-muted">Aucun département.</p> : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 print:grid-cols-2 print:gap-[4mm]">
              {places.map((p) => <Label key={p.id} kind="Département" name={p.name} code={placeTag(p.id)} big />)}
            </div>
          )}
        </section>
      )}
      {show !== "places" && (
        <section className="print:break-before-page">
          <h2 className="mb-2 text-[17px] font-semibold print:hidden">Articles · {list.length}</h2>
          {list.length === 0 ? <p className="text-[15px] text-muted">Aucun article ne correspond.</p> : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 print:grid-cols-3 print:gap-[3mm]">
              {list.map((p) => <Label key={p.id} name={p.name} sub={p.pack} code={productTag(p.id)} />)}
            </div>
          )}
        </section>
      )}
      </div>
    </>
  );
}

import { ArrowLeft, Download, Search } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Card, Empty, PageHeader, buttonCls } from "@/components/ui/primitives";
import { FamilyIcon, PlaceIcon } from "@/components/ui/stock-visuals";
import { cn } from "@/lib/cn";
import { mad, qty } from "@/lib/format";
import { getContext } from "@/server/context";
import { fold, stockByPlace, type ProductRow } from "@/server/stock";

export const metadata = { title: "Stock par département" };

const articles = (c: number) => (c === 0 ? "Vide" : `${c} article${c > 1 ? "s" : ""}`);
const note = (p: ProductRow) => (p.status === "out" ? "Rupture" : p.status === "low" ? "Bientôt épuisé" : null);

/** For the owner, to read only: what each department holds, and where each product is. */
export default async function DirectionStockPage({ searchParams }: PageProps<"/direction/stock">) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const { db, org } = await getContext("direction");
  const { places, products } = await stockByPlace(db, org.id);
  const byProduct = one(sp.vue) === "produits", q = one(sp.q).trim();
  const place = places.find((p) => p.id === one(sp.d)) ?? places[0];
  const shown = products.filter((p) => !q || fold(p.name).includes(fold(q)));
  const inPlace = new Map(places.map((p) => [p.id, new Map(p.items.map((i) => [i.product.id, i.quantity]))]));
  const tab = (on: boolean) => cn("h-11 whitespace-nowrap rounded-full px-5 text-[16px] leading-[44px]", on ? "bg-accent-soft font-semibold text-accent-ink" : "text-ink-2 active:bg-fill");
  // Lists scroll in their own frame, so the page itself stays on one tablet screen.
  const frame = "md:max-h-[max(300px,calc(100dvh-400px))] md:overflow-y-auto";

  return (
    <div className="animate-rise">
      <PageHeader title="Stock par département" description={`${products.length} produits · ${places.length} département${places.length > 1 ? "s" : ""} · valeur ${mad(products.reduce((a, p) => a + p.value, 0))}`}
        actions={<>
          <a href="/direction/stock/export" download className={buttonCls("secondary")}><Download className="size-4" /> Excel</a>
          <Link href="/direction" className={buttonCls("secondary")}><ArrowLeft className="size-4" /> Retour à la direction</Link>
        </>} />

      <div className="mb-3 flex min-h-11 flex-wrap items-center gap-2">
        <Link href="/direction/stock" aria-current={!byProduct ? "page" : undefined} className={tab(!byProduct)}>Par département</Link>
        <Link href={"/direction/stock?vue=produits" as Route} aria-current={byProduct ? "page" : undefined} className={tab(byProduct)}>Par produit</Link>
        {byProduct && (
          <form action="/direction/stock" className="relative ml-auto">
            <input type="hidden" name="vue" value="produits" />
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input name="q" defaultValue={q} placeholder="Rechercher un produit…" aria-label="Rechercher un produit" className="h-11 w-72 max-w-full rounded-full border border-line bg-surface pl-10 pr-3 text-[16px] outline-none focus:border-accent" />
          </form>
        )}
      </div>

      {byProduct ? (
        <Card className="overflow-hidden">
          {shown.length === 0 ? <Empty title="Aucun produit ne correspond" text="Essayez un autre mot." action={<Link href={"/direction/stock?vue=produits" as Route} className={buttonCls("secondary")}>Voir tous les produits</Link>} /> : (
            <div className={cn("relative overflow-x-auto", frame)}>
              <table className="w-full border-separate border-spacing-0 text-[16px]">
                <thead>
                  <tr className="text-[14px] text-muted [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-b [&>th]:border-line [&>th]:bg-surface [&>th]:px-3 [&>th]:py-3 [&>th]:font-semibold">
                    <th scope="col" className="left-0 !z-20 text-left">Produit</th>
                    <th scope="col" className="text-right text-ink">Total</th>
                    {places.map((l) => <th key={l.id} scope="col" className="min-w-28 text-right">{l.name}</th>)}
                    <th scope="col" className="text-right">Valeur</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.id} className="[&>*]:border-b [&>*]:border-line/70 [&>*]:px-3 [&>*]:py-2">
                      <th scope="row" className="sticky left-0 min-w-44 bg-surface text-left font-medium">
                        <span className="flex items-center gap-2.5"><FamilyIcon name={p.category} article={p.name} className="hidden size-9 sm:grid" />
                          <span className="leading-tight">{p.name}{note(p) && <span className={cn("block text-[14px] font-semibold", p.status === "out" ? "text-bad" : "text-warn")}>{note(p)}</span>}</span></span>
                      </th>
                      <td className={cn("num whitespace-nowrap text-right font-bold", p.status === "out" && "text-bad")}>{qty(p.quantity, p.unit)}</td>
                      {places.map((l) => {
                        const v = inPlace.get(l.id)!.get(p.id);
                        return <td key={l.id} className={cn("num whitespace-nowrap text-right", v === undefined ? "text-faint" : v < 0 && "font-semibold text-bad")}>{v === undefined ? <><span aria-hidden>–</span><span className="sr-only">rien</span></> : qty(v, p.unit)}</td>;
                      })}
                      <td className="num whitespace-nowrap text-right text-muted">{mad(p.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : !place ? <Card><Empty title="Aucun département" text="Ajoutez vos départements dans les réglages." /></Card> : (
        <div className="grid gap-4 md:grid-cols-[270px_1fr]">
          <nav aria-label="Départements" className={cn("grid grid-cols-2 content-start gap-2.5 md:grid-cols-1", frame)}>
            {places.map((l) => {
              const on = l.id === place.id;
              return (
                <Link key={l.id} href={`/direction/stock?d=${l.id}` as Route} scroll={false} aria-current={on ? "true" : undefined}
                  className={cn("flex items-center gap-3 rounded-2xl border-2 bg-surface p-3", on ? "border-accent" : "border-transparent active:bg-fill")}>
                  <PlaceIcon name={l.name} className="hidden size-11 sm:grid" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] font-semibold leading-tight">{l.name}</span>
                    <span className="block text-[15px] text-ink-2">{articles(l.items.length)}</span>
                    <span className="num block text-[14px] text-muted">{mad(l.value)}{l.low > 0 && <b className="font-semibold text-warn"> · {l.low} à racheter</b>}</span>
                  </span>
                </Link>
              );
            })}
          </nav>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line px-5 py-3">
              <h2 className="text-[19px] font-bold">{place.name}</h2>
              <p className="num text-[15px] text-muted">{articles(place.items.length)} · {mad(place.value)}</p>
            </div>
            {place.items.length === 0 ? <Empty title="Ce département est vide" /> : (
              <ul className="px-5 md:max-h-[max(240px,calc(100dvh-454px))] md:overflow-y-auto">
                {place.items.map(({ product: p, quantity, value }) => (
                  <li key={p.id} className="flex min-h-16 items-center gap-3 border-b border-line/70 py-2 last:border-0">
                    <FamilyIcon name={p.category} article={p.name} />
                    <span className="min-w-0 flex-1 text-[16px] font-medium leading-tight">{p.name}
                      {quantity < 0 ? <span className="block text-[14px] font-semibold text-bad">Sorti sans entrée saisie</span> : note(p) && <span className={cn("block text-[14px] font-semibold", p.status === "out" ? "text-bad" : "text-warn")}>{note(p)}</span>}
                    </span>
                    {Math.abs(p.quantity - quantity) > 1e-6 && <span className="num hidden text-[14px] text-muted sm:block">sur {qty(p.quantity, p.unit)} en tout</span>}
                    <span className="w-28 text-right"><b className={cn("num block text-[17px]", quantity < 0 && "text-bad")}>{qty(quantity, p.unit)}</b><span className="num text-[14px] text-muted">{mad(value)}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

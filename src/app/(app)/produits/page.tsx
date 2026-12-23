import { asc, eq } from "drizzle-orm";
import { ChevronRight, ScanBarcode, Search, ShoppingBasket, Tags, ArrowLeftRight } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import { categories, suppliers } from "@/db/schema";
import { cn } from "@/lib/cn";
import { mad, qty } from "@/lib/format";
import { getContext } from "@/server/context";
import { listProducts } from "@/server/stock";
import { AddProduct } from "./product-ui";

export const metadata = { title: "Stock" };

const STATUS = [
  { key: "", label: "Tout" },
  { key: "low", label: "Stock bas" },
  { key: "out", label: "Rupture" },
];

export default async function ProduitsPage({ searchParams }: PageProps<"/produits">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const cat = typeof sp.cat === "string" ? sp.cat : "";
  const status = typeof sp.status === "string" ? sp.status : "";
  const { db, org } = await getContext("stock");

  const [all, rows, cats, sups] = await Promise.all([
    listProducts(db, org.id),
    listProducts(db, org.id, { q, cat, status }),
    db.select().from(categories).where(eq(categories.organizationId, org.id)).orderBy(asc(categories.sortOrder)),
    db.select().from(suppliers).where(eq(suppliers.organizationId, org.id)).orderBy(asc(suppliers.name)),
  ]);
  const count = { "": all.length, low: all.filter((p) => p.status === "low").length, out: all.filter((p) => p.status === "out").length } as Record<string, number>;
  const usedCats = cats.filter((c) => all.some((p) => p.categoryId === c.id));
  const href = (p: Record<string, string>) => {
    const s = new URLSearchParams({ ...(q && { q }), ...(cat && { cat }), ...(status && { status }), ...p });
    for (const [k, v] of [...s]) if (!v) s.delete(k);
    const str = s.toString();
    return str ? `/produits?${str}` : "/produits";
  };
  const chip = (active: boolean) => cn("h-11 whitespace-nowrap rounded-full px-4 text-[16px] leading-[44px]", active ? "bg-accent-soft font-semibold text-accent-ink" : "text-ink-2 hover:bg-subtle");

  return (
    <div className="animate-rise">
      <PageHeader
        title="Stock"
        description={`${all.length} produits · valeur ${mad(all.reduce((a, p) => a + p.value, 0))}`}
        actions={<>
          <LinkButton href="/deplacer"><ArrowLeftRight className="size-4" /> Déplacer</LinkButton>
          <LinkButton href="/scanner"><ScanBarcode className="size-4" /> Scanner</LinkButton>
          <LinkButton href="/achat-rapide"><ShoppingBasket className="size-4" /> Achat rapide</LinkButton>
          <LinkButton href="/etiquettes"><Tags className="size-4" /> Étiquettes</LinkButton>
          <AddProduct categories={cats.map((c) => ({ id: c.id, name: c.name }))} suppliers={sups.map((s) => ({ id: s.id, name: s.name }))} />
        </>}
      />

      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-line px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <form className="relative" action="/produits">
              {cat && <input type="hidden" name="cat" value={cat} />}
              {status && <input type="hidden" name="status" value={status} />}
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input name="q" defaultValue={q} placeholder="Rechercher un produit…" aria-label="Rechercher un produit" className="h-11 w-72 max-w-full rounded-full border border-transparent bg-fill pl-10 pr-3 text-[16px] outline-none focus:border-accent focus:bg-surface" />
            </form>
            <div className="flex gap-1">
              {STATUS.map((s) => (
                <Link key={s.key} href={href({ status: s.key })} className={chip(status === s.key)}>
                  {s.label} <span className="num opacity-60">{count[s.key]}</span>
                </Link>
              ))}
            </div>
          </div>
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1">
            <Link href={href({ cat: "" })} className={chip(!cat)}>Toutes les familles</Link>
            {usedCats.map((c) => <Link key={c.id} href={href({ cat: c.id })} className={chip(cat === c.id)}>{c.name}</Link>)}
          </div>
        </div>

        {rows.length === 0 ? (
          <Empty
            title={all.length === 0 ? "Aucun produit pour l'instant" : "Aucun produit ne correspond"}
            text={all.length === 0 ? "Ajoutez vos produits pour suivre votre stock." : "Essayez un autre mot ou enlevez les filtres."}
            action={all.length > 0 ? <LinkButton href="/produits">Enlever les filtres</LinkButton> : undefined}
          />
        ) : (
          <ul>
            {rows.map((p) => (
              <li key={p.id} className="border-b border-line/70 last:border-0">
                <Link href={`/produits/${p.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-subtle/50">
                  <span className={cn("size-2.5 shrink-0 rounded-full", p.status === "out" ? "bg-bad" : p.status === "low" ? "bg-accent" : "bg-ok/60")} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[16px] font-medium">{p.name}</div>
                    <div className="truncate font-sans text-[14px] text-muted">{p.category}{p.supplier ? ` · ${p.supplier}` : ""}</div>
                  </div>
                  {p.status !== "ok" && <Badge tone={p.status === "out" ? "bad" : "accent"} className="max-sm:hidden">{p.status === "out" ? "Rupture" : "Stock bas"}</Badge>}
                  <div className="w-28 shrink-0 text-right">
                    <div className={cn("num text-[16px] font-semibold", p.status === "out" && "text-bad")}>{qty(p.quantity, p.unit)}</div>
                    {p.quantity < 0 && <div className="text-[12.5px] text-bad">Vendu sans achat saisi</div>}
                    <div className="num text-[13px] text-muted">{mad(p.value)}</div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-faint" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

import { asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PageForm } from "@/components/ui/page-form";
import { Badge, Card, Empty, PageHeader, Segmented } from "@/components/ui/primitives";
import { suppliers } from "@/db/schema";
import { isoDate, qty } from "@/lib/format";
import { orderSuggestions } from "@/domain/stock-insights";
import { getContext } from "@/server/context";
import { listProducts } from "@/server/stock";
import { createOrder } from "../actions";

export const metadata = { title: "Nouvelle commande" };

export default async function NewOrderPage({ searchParams }: PageProps<"/commandes/nouvelle">) {
  const sp = await searchParams;
  const { db, org } = await getContext("purchases");
  const sups = await db.select().from(suppliers).where(eq(suppliers.organizationId, org.id)).orderBy(asc(suppliers.name));
  const supplier = sups.find((s) => s.id === sp.f) ?? sups[0];
  const all = await listProducts(db, org.id);
  // The supplier's usual products first; every other product stays available below.
  const mine = all.filter((p) => p.supplierId === supplier?.id);
  const others = all.filter((p) => p.supplierId !== supplier?.id);
  const expected = supplier ? isoDate(new Date(Date.now() + supplier.leadTimeDays * 864e5)) : "";
  /** Packs to order, from what was really used these last 14 days. */
  const needs = new Map((await orderSuggestions(db, org.id)).map((x) => [x.productId, x.packs]));
  const suggest = (p: (typeof all)[number]) => needs.get(p.id) ?? 0;

  const row = (p: (typeof all)[number], suggested: number) => (
    <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line/70 px-5 py-3 last:border-0">
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2 text-[15px] font-medium">{p.name}{p.status !== "ok" && <Badge tone={p.status === "out" ? "bad" : "accent"}>{p.status === "out" ? "Rupture" : "Stock bas"}</Badge>}</div>
        <div className="text-[13.5px] text-muted">En stock : {qty(Math.max(0, p.quantity), p.unit)} · {p.purchaseUnit}</div>
      </div>
      <label className="flex items-center gap-2 text-[13.5px] text-muted">
        Colis
        <input name={`q_${p.id}`} defaultValue={suggested || ""} inputMode="decimal" placeholder="0" aria-label={`Colis de ${p.name}`} className={cn(inputCls, "num w-20 text-right")} />
      </label>
      <label className="flex items-center gap-2 text-[13.5px] text-muted">
        Prix du colis
        <input name={`p_${p.id}`} defaultValue={String(Math.round(p.avgCost * p.factor * 100) / 100).replace(".", ",")} inputMode="decimal" aria-label={`Prix du colis de ${p.name}`} className={cn(inputCls, "num w-28 text-right")} />
      </label>
    </li>
  );

  return (
    <div className="animate-rise">
      <Link href="/commandes" className="mb-4 inline-flex h-11 items-center gap-1.5 text-[14px] text-muted hover:text-ink"><ArrowLeft className="size-4" /> Retour aux commandes</Link>
      <PageHeader title="Nouvelle commande" description="Choisissez le fournisseur, puis indiquez les colis à commander." />
      {!supplier ? (
        <Card><Empty title="Aucun fournisseur" text="Ajoutez d'abord un fournisseur." /></Card>
      ) : (
        <>
          <div className="mb-5"><Segmented active={supplier.id} items={sups.map((s) => ({ key: s.id, label: s.name, href: `/commandes/nouvelle?f=${s.id}` }))} /></div>
          <PageForm key={supplier.id} action={createOrder} submit="Enregistrer la commande" hidden={{ supplierId: supplier.id }}>
            <Card className="mb-5 flex flex-wrap items-center gap-4 px-5 py-4">
              <label className="flex items-center gap-2 text-[14px] text-ink-2">Livraison prévue le <input type="date" name="expectedAt" defaultValue={expected} className={cn(inputCls, "w-44")} /></label>
              <label className="flex min-w-0 flex-1 items-center gap-2 text-[14px] text-ink-2">Remarque <input name="notes" className={inputCls} /></label>
            </Card>
            <Card className="mb-5 overflow-hidden">
              <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">Produits de {supplier.name}</h2>
              {mine.length === 0 ? <Empty title="Aucun produit rattaché à ce fournisseur" text="Vous pouvez commander n'importe quel produit ci-dessous." /> : <ul>{mine.map((p) => row(p, suggest(p)))}</ul>}
            </Card>
            {others.length > 0 && (
              <details className="rounded-[var(--radius-card)] border border-line bg-surface shadow-card">
                <summary className="cursor-pointer px-5 py-3 text-[15px] font-medium">Autres produits ({others.length})</summary>
                <ul className="border-t border-line">{others.map((p) => row(p, 0))}</ul>
              </details>
            )}
          </PageForm>
        </>
      )}
    </div>
  );
}

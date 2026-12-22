import { asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge, Card, Empty } from "@/components/ui/primitives";
import { categories, suppliers } from "@/db/schema";
import { displayUnit } from "@/domain/stock-ops";
import { placeBalances } from "@/domain/stock-places";
import { cn } from "@/lib/cn";
import { mad, n, qty, timeShort } from "@/lib/format";
import { getContext } from "@/server/context";
import { listMovements, listProducts, MOVEMENT_LABEL } from "@/server/stock";
import { archiveProduct, changeMainPlace, undoMovement } from "../actions";
import { MoveStock } from "../places-ui";
import { EditProduct, StockActions } from "../product-ui";

export const metadata = { title: "Produit" };

export default async function ProductPage({ params }: PageProps<"/produits/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { db, org } = await getContext("stock");
  const [p] = await listProducts(db, org.id, { id });
  if (!p) notFound();
  const { rows: moves, total } = await listMovements(db, org.id, { productId: id, limit: 12 });

  const [cats, sups] = await Promise.all([
    db.select({ id: categories.id, name: categories.name }).from(categories).where(eq(categories.organizationId, org.id)).orderBy(asc(categories.sortOrder)),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.organizationId, org.id)).orderBy(asc(suppliers.name)),
  ]);
  const places = await placeBalances(db, org.id, id);
  const mainId = places.find((x) => x.main)?.locationId ?? null;
  const du = displayUnit(p.unit);
  const current = `${n(p.quantity / du.factor)} ${du.label}${p.quantity < 0 ? " (vendu sans achat saisi : à recompter)" : ""}`;
  const packPrice = p.avgCost * p.factor;
  const facts = [
    { label: "Alerte en dessous de", value: qty(p.minStock, p.unit) },
    { label: "Acheté par", value: p.purchaseUnit },
    { label: "Prix moyen du colis", value: mad(packPrice, { decimals: true }) },
    { label: "Fournisseur", value: p.supplier ?? "Aucun" },
    { label: "Consommation", value: p.avgDaily > 0 ? `${qty(p.avgDaily, p.unit)} par jour` : "—" },
  ];

  return (
    <div className="animate-rise">
      <Link href="/produits" className="mb-4 inline-flex h-11 items-center gap-1.5 text-[15px] text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Retour au stock
      </Link>

      <Card className="mb-6 overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-5 px-7 py-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{p.name}</h1>
              {p.status !== "ok" && <Badge tone={p.status === "out" ? "bad" : "accent"}>{p.status === "out" ? "Rupture" : "Stock bas"}</Badge>}
              {p.tracking === "REUSABLE_ASSET" && <Badge>Matériel réutilisable</Badge>}
            </div>
            <p className="mt-0.5 text-[16px] text-muted">{p.category}</p>
            <div className="mt-5 flex items-baseline gap-3">
              <span className={cn("num text-[44px] font-semibold leading-none tracking-[-0.03em]", p.status === "out" && "text-bad")}>{current}</span>
              <span className="text-[16px] text-muted">en stock · {mad(p.value)}</span>
            </div>
            {p.daysLeft !== null && p.status !== "out" && (
              <p className="mt-2 text-[16px] text-ink-2">
                Assez pour {p.daysLeft < 1 ? "moins d'un jour" : `environ ${Math.floor(p.daysLeft)} jour${p.daysLeft >= 2 ? "s" : ""}`} au rythme actuel.
              </p>
            )}
          </div>
          <StockActions p={{ id: p.id, name: p.name, purchaseUnit: p.purchaseUnit, unitLabel: du.label, current, lastPackPrice: packPrice ? String(Math.round(packPrice * 100) / 100).replace(".", ",") : "", places: places.map((x) => ({ id: x.locationId, name: x.name })), mainId }} />
        </div>
        <dl className="grid grid-cols-2 border-t border-line bg-subtle/50 sm:grid-cols-3">
          {facts.map((f) => (
            <div key={f.label} className="border-b border-r border-line/70 px-7 py-3.5">
              <dt className="text-[13px] text-muted">{f.label}</dt>
              <dd className="num mt-0.5 text-[16px] font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {places.length > 1 && (
        <Card className="mb-6 overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-7 pb-3 pt-5">
            <div>
              <h2 className="text-[18px] font-semibold">Où est le stock</h2>
              <p className="text-[15px] text-muted">Les ventes prennent d'abord dans le lieu principal, puis dans les autres.</p>
            </div>
            <MoveStock productId={p.id} unitLabel={du.label} mainId={mainId} places={places.map((x) => ({ id: x.locationId, name: x.name, quantity: x.quantity, label: `${n(x.quantity / du.factor)} ${du.label}` }))} />
          </div>
          <ul className="border-t border-line">
            {places.map((x) => (
              <li key={x.locationId} className="flex min-h-14 flex-wrap items-center gap-x-3 border-b border-line/70 px-7 py-2 last:border-0">
                <span className="w-full text-[16px] font-medium sm:w-auto sm:flex-1">{x.name}</span>
                {x.main
                  ? <Badge tone="accent">Lieu principal</Badge>
                  : <ActionButton action={changeMainPlace.bind(null, p.id, x.locationId)} label="Mettre en principal" variant="ghost" size="md" />}
                <span className={cn("num ml-auto w-28 text-right text-[16px] font-semibold", x.quantity === 0 && "font-normal text-faint", x.quantity < 0 && "text-bad")}>{n(x.quantity / du.factor)} {du.label}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <EditProduct p={{ id: p.id, name: p.name, categoryId: p.categoryId, purchaseUnit: p.purchaseUnit, minStock: String(p.minStock / du.factor).replace(".", ","), supplierId: p.supplierId ?? "", unitLabel: du.label }} categories={cats} suppliers={sups} />
        <ActionButton action={archiveProduct.bind(null, p.id)} label="Retirer de la liste" confirm="Retirer ce produit ?" variant="ghost" size="md" />
      </div>

      <Card>
        <div className="flex items-center justify-between px-7 pb-3 pt-6">
          <h2 className="text-[18px] font-semibold">Historique</h2>
          {total > moves.length && <Link href={`/mouvements?p=${p.id}`} className="inline-flex h-11 items-center text-[15px] text-accent-ink underline underline-offset-2">Tout voir ({total})</Link>}
        </div>
        {moves.length === 0 ? (
          <Empty title="Aucun mouvement" text="Les entrées et sorties de ce produit apparaîtront ici." />
        ) : (
          <ul className="px-7 pb-3">
            {moves.map((m) => {
              const meta = MOVEMENT_LABEL[m.type] ?? { label: m.type, tone: "neutral" as const };
              return (
                <li key={m.id} className="flex items-center gap-4 border-t border-line py-3">
                  <div className="w-24 shrink-0 text-[15px] text-muted">
                    <div className="num text-ink-2">{m.at.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</div>
                    <div className="num text-[13px]">{timeShort(m.at)}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <Badge tone={meta.tone}>{meta.label}</Badge>{m.cancelled && <Badge tone="warn" className="ml-1.5">Annulé</Badge>}
                    {(m.notes || m.reference || m.place) && <div className="mt-0.5 truncate text-[15px] text-muted">{[m.place, m.notes || m.reference].filter(Boolean).join(" · ")}</div>}
                  </div>
                  <div className={cn("num shrink-0 text-right text-[16px] font-semibold", m.quantity > 0 ? "text-ok" : "text-ink")}>
                    {m.quantity > 0 ? "+" : "−"}{qty(Math.abs(m.quantity), m.unit)}
                  </div>
                  {m.cancellable && <ActionButton action={undoMovement.bind(null, m.id)} label="Annuler" confirm="Annuler cette saisie ?" variant="ghost" size="md" />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

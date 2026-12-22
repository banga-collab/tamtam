import { sql } from "drizzle-orm";
import { Settings2 } from "lucide-react";
import { inputCls } from "@/components/ui/styles";
import { PageForm } from "@/components/ui/page-form";
import { Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import Link from "next/link";
import { displayUnit } from "@/domain/stock-ops";
import { listPlaces } from "@/domain/stock-places";
import { cn } from "@/lib/cn";
import { mad, n } from "@/lib/format";
import { getContext } from "@/server/context";
import { saveQuickCount } from "./actions";

export const metadata = { title: "Comptage rapide" };

export default async function QuickCountPage({ searchParams }: PageProps<"/comptage">) {
  const sp = await searchParams;
  const { db, org } = await getContext("stock");
  const places = await listPlaces(db, org.id);
  const lieu = typeof sp.lieu === "string" ? places.find((x) => x.id === sp.lieu) : undefined;
  const chip = (on: boolean) => cn("inline-flex h-12 shrink-0 items-center rounded-full border px-4 text-[16px] font-medium", on ? "border-accent/30 bg-accent-soft font-semibold text-accent-ink" : "border-line bg-surface text-ink-2 active:bg-subtle");
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT p.id, p.name, u.code AS unit, c.name AS category,
      (SELECT max(k.approved_at) FROM inventory_count_items i JOIN inventory_counts k ON k.id = i.inventory_count_id
        WHERE i.product_id = p.id AND i.counted_quantity IS NOT NULL AND k.status = 'APPROVED') AS last_count
    FROM products p JOIN units u ON u.id = p.stock_unit_id JOIN categories c ON c.id = p.category_id
    WHERE p.organization_id = ${org.id} AND p.is_active AND p.quick_count ORDER BY c.sort_order, p.name`);
  const done = typeof sp.fait === "string" && /^[0-9a-f-]{36}$/i.test(sp.fait)
    ? await db.execute<Record<string, string | null>>(sql`
        SELECT p.name, u.code AS unit, i.expected_quantity, i.counted_quantity, p.avg_cost
        FROM inventory_count_items i JOIN inventory_counts k ON k.id = i.inventory_count_id JOIN products p ON p.id = i.product_id JOIN units u ON u.id = p.stock_unit_id
        WHERE k.id = ${sp.fait} AND k.organization_id = ${org.id} AND i.counted_quantity IS NOT NULL ORDER BY p.name`)
    : null;
  const ago = (d: string | null) => {
    if (!d) return "jamais compté";
    const days = Math.floor((Date.now() - new Date(d).getTime()) / 864e5);
    return days <= 0 ? "compté aujourd'hui" : days === 1 ? "compté hier" : `compté il y a ${days} jours`;
  };

  return (
    <div className="animate-rise">
      <PageHeader title="Comptage rapide" description="Comptez les produits importants, chaque soir si possible. Laissez vide ce que vous n'avez pas compté."
        actions={<LinkButton href="/comptage/produits"><Settings2 className="size-4" /> Choisir les produits</LinkButton>} />

      {places.length > 1 && (
        <nav aria-label="Lieu à compter" className="mb-4 flex gap-2 overflow-x-auto pb-1">
          <Link href="/comptage" aria-current={!lieu ? "true" : undefined} className={chip(!lieu)}>Tout le stock</Link>
          {places.map((x) => <Link key={x.id} href={`/comptage?lieu=${x.id}`} aria-current={lieu?.id === x.id ? "true" : undefined} className={chip(lieu?.id === x.id)}>{x.name}</Link>)}
        </nav>
      )}
      {lieu && <p className="mb-4 rounded-xl bg-accent-soft px-4 py-3 text-[16px] text-accent-ink">Vous comptez seulement <b>{lieu.name}</b>. Écrivez ce qu'il y a dans ce lieu, pas le stock total.</p>}

      {done && done.rows.length > 0 && (() => {
        const gaps = done.rows.map((x) => ({ name: x.name!, avg_cost: x.avg_cost, du: displayUnit(x.unit!), diff: Number(x.counted_quantity) - Number(x.expected_quantity) }));
        const value = gaps.reduce((a, x) => a + x.diff * Number(x.avg_cost), 0);
        const off = gaps.filter((x) => x.diff !== 0);
        return (
          <Card className={cn("mb-5 px-5 py-4", off.length ? "border-warn/40" : "border-ok/40")} role="status">
            <h2 className="text-[16px] font-semibold">{off.length === 0 ? "Comptage enregistré : tout correspond." : `Comptage enregistré : ${off.length} écart${off.length > 1 ? "s" : ""}, ${mad(value, { sign: true })}`}</h2>
            {off.length > 0 && (
              <ul className="mt-2 space-y-1 text-[16px]">
                {off.map((x) => (
                  <li key={x.name} className="flex justify-between gap-3">
                    <span>{x.name}</span>
                    <span className={cn("num font-medium", x.diff < 0 ? "text-bad" : "text-ok")}>{x.diff > 0 ? "+" : "−"}{n(Math.abs(x.diff) / x.du.factor)} {x.du.label}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[14px] text-muted">Le stock a été corrigé. Le détail est dans « Écarts ».</p>
          </Card>
        );
      })()}

      {r.rows.length === 0 ? (
        <Card><Empty title="Aucun produit choisi" text="Choisissez les produits chers ou sensibles à compter souvent : café, viande, fromage, huile…" action={<LinkButton href="/comptage/produits" variant="primary">Choisir les produits</LinkButton>} /></Card>
      ) : (
        <PageForm action={saveQuickCount} submit="Enregistrer le comptage" hidden={lieu ? { lieu: lieu.id } : undefined}>
          <Card className="overflow-hidden">
            <ul>
              {r.rows.map((p) => {
                const du = displayUnit(p.unit!);
                return (
                  <li key={p.id} className="flex items-center gap-4 border-b border-line/70 px-5 py-3 last:border-0">
                    <label htmlFor={`c_${p.id}`} className="min-w-0 flex-1">
                      <span className="block text-[17px] font-medium">{p.name}</span>
                      <span className="text-[14px] text-muted">{ago(p.last_count)}</span>
                    </label>
                    <input id={`c_${p.id}`} name={`c_${p.id}`} inputMode="decimal" placeholder="—" autoComplete="off" className={cn(inputCls, "num h-14 w-28 text-center text-[20px]")} />
                    <span className="w-14 text-[16px] text-muted">{du.label}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
          <p className="mt-3 text-[14px] text-muted">La quantité attendue n'est pas affichée exprès : on compte mieux sans la connaître.</p>
        </PageForm>
      )}
    </div>
  );
}

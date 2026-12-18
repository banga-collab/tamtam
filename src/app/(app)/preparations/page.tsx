import { sql } from "drizzle-orm";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import { loadBook } from "@/domain/operations";
import { displayUnit } from "@/domain/stock-ops";
import { dateShort, mad, n, timeShort } from "@/lib/format";
import { getContext } from "@/server/context";
import { undoPreparation } from "./actions";
import { KeepPrep, MakePrep } from "./prep-ui";

export const metadata = { title: "Préparations" };

export default async function PreparationsPage() {
  const { db, org } = await getContext("stock");
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT rc.id, rc.name, rc.output_product_id, rc.output_quantity, u.code AS unit, p.avg_cost, p.shelf_life_days,
      COALESCE((SELECT SUM(b.quantity) FROM stock_balances b WHERE b.product_id = p.id), 0) AS qty
    FROM recipes rc LEFT JOIN products p ON p.id = rc.output_product_id LEFT JOIN units u ON u.id = p.stock_unit_id
    WHERE rc.organization_id = ${org.id} AND rc.menu_item_id IS NULL ORDER BY rc.name`);
  const book = await loadBook(db, org.id);
  const names = await db.execute<{ id: string; name: string; unit: string }>(sql`SELECT p.id, p.name, u.code AS unit FROM products p JOIN units u ON u.id = p.stock_unit_id WHERE p.organization_id = ${org.id}`);
  const prod = new Map(names.rows.map((p) => [p.id, p]));
  const needs = (recipeId: string) => (book.book.get(recipeId)?.lines ?? []).map((l) => {
    if (l.subRecipeId) return { qty: l.quantity, unit: "portion(s)", name: r.rows.find((x) => x.id === l.subRecipeId)?.name ?? "préparation" };
    const p = prod.get(l.productId!);
    if (!p) return null;
    const du = displayUnit(p.unit);
    return { qty: l.quantity * (1 + (l.wastePercent ?? 0) / 100) / du.factor, unit: du.label, name: p.name };
  }).filter((x) => x !== null);
  const stocked = r.rows.filter((x) => x.output_product_id);
  const loose = r.rows.filter((x) => !x.output_product_id);
  const recent = await db.execute<Record<string, string | null>>(sql`
    SELECT m.source_id AS batch, m.quantity, m.total_cost, m.occurred_at, p.name, u.code AS unit, us.name AS user_name,
      EXISTS (SELECT 1 FROM stock_movements x WHERE x.reverses_movement_id = m.id) AS cancelled
    FROM stock_movements m JOIN products p ON p.id = m.product_id JOIN units u ON u.id = p.stock_unit_id LEFT JOIN users us ON us.id = m.user_id
    WHERE m.organization_id = ${org.id} AND m.type = 'PRODUCTION_OUTPUT' ORDER BY m.occurred_at DESC LIMIT 12`);
  const yes = (v: string | null) => String(v) === "true" || String(v) === "t";

  return (
    <div className="animate-rise">
      <PageHeader title="Préparations" description="Sauces, pâtes, jus… préparés à l'avance. Préparer fait sortir les ingrédients du stock et y fait entrer la préparation." />
      {r.rows.length === 0 ? (
        <Card><Empty title="Aucune préparation" text="Créez d'abord une préparation dans « Recettes et menu », avec ses ingrédients." action={<LinkButton href="/recettes" variant="primary">Ouvrir les recettes</LinkButton>} /></Card>
      ) : (
        <div className="space-y-5">
          {stocked.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {stocked.map((x) => {
                const du = displayUnit(x.unit!);
                const qty = Number(x.qty) / du.factor;
                const lines = needs(x.id!);
                return (
                  <Card key={x.id} className="flex flex-col gap-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-[17px] font-semibold">{x.name}</h2>
                        <p className="text-[13.5px] text-muted">{Number(x.avg_cost) > 0 ? `${mad(Number(x.avg_cost) * du.factor, { decimals: true })} par ${du.label === "pièces" ? "pièce" : du.label}` : "Pas encore préparée"}{x.shelf_life_days ? ` · se garde ${x.shelf_life_days} j` : ""}</p>
                      </div>
                      <div className="text-right"><div className={`num text-[26px] font-semibold leading-none ${qty <= 0 ? "text-bad" : ""}`}>{n(qty)}</div><div className="text-[13px] text-muted">{du.label} en stock</div></div>
                    </div>
                    {qty < 0 && <p className="rounded-lg bg-bad-soft px-3 py-2 text-[13.5px] text-bad">Stock négatif : des plats ont été vendus sans que la préparation soit enregistrée.</p>}
                    {lines.length === 0
                      ? <LinkButton href={`/recettes/${x.id}`}>Ajouter les ingrédients</LinkButton>
                      : <div className="flex items-center gap-2"><MakePrep recipeId={x.id!} name={x.name!} unit={du.label} factor={du.factor} batch={String(Number(x.output_quantity) / du.factor).replace(".", ",")} needs={lines} /><KeepPrep recipeId={x.id!} name={x.name!} edit /></div>}
                  </Card>
                );
              })}
            </div>
          )}
          {loose.length > 0 && (
            <Card className="overflow-hidden">
              <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">Préparations faites à la minute (non suivies en stock)</h2>
              <ul>
                {loose.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 last:border-0">
                    <span className="text-[15.5px]">{x.name} <span className="text-[13.5px] text-muted">· les plats consomment directement ses ingrédients</span></span>
                    <KeepPrep recipeId={x.id!} name={x.name!} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {recent.rows.length > 0 && (
            <Card className="overflow-hidden">
              <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">Dernières préparations</h2>
              <ul>
                {recent.rows.map((m) => {
                  const du = displayUnit(m.unit!);
                  return (
                    <li key={m.batch} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line/70 px-5 py-3 last:border-0">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[15.5px] font-medium">{n(Number(m.quantity) / du.factor)} {du.label} de {m.name}{yes(m.cancelled) && <Badge tone="warn">Annulée</Badge>}</div>
                        <div className="text-[13.5px] text-muted">{dateShort(new Date(m.occurred_at!))} à {timeShort(new Date(m.occurred_at!))}{m.user_name ? ` · ${m.user_name}` : ""} · ingrédients : {mad(Number(m.total_cost))}</div>
                      </div>
                      {!yes(m.cancelled) && m.batch && <ActionButton action={undoPreparation.bind(null, m.batch)} label="Annuler" confirm="Annuler cette préparation ?" variant="ghost" />}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

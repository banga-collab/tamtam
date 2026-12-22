import { sql } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inputCls } from "@/components/ui/styles";
import { PageForm } from "@/components/ui/page-form";
import { Badge, Button, Card, PageHeader } from "@/components/ui/primitives";
import { displayUnit } from "@/domain/stock-ops";
import { cn } from "@/lib/cn";
import { dateShort, mad, n } from "@/lib/format";
import { getContext } from "@/server/context";
import { saveCount } from "../actions";

export const metadata = { title: "Inventaire" };

export default async function CountPage({ params }: PageProps<"/inventaires/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { db, org } = await getContext("stock");
  const head = await db.execute<Record<string, string | null>>(sql`SELECT c.*, CASE WHEN c.one_location THEN l.name END AS place FROM inventory_counts c LEFT JOIN locations l ON l.id = c.location_id WHERE c.id = ${id} AND c.organization_id = ${org.id}`);
  const count = head.rows[0];
  if (!count) notFound();
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT i.id, i.expected_quantity, i.counted_quantity, p.name, p.avg_cost, u.code AS unit, c.name AS category, c.sort_order
    FROM inventory_count_items i JOIN products p ON p.id = i.product_id JOIN units u ON u.id = p.stock_unit_id JOIN categories c ON c.id = p.category_id
    WHERE i.inventory_count_id = ${id} ORDER BY c.sort_order, p.name`);
  const open = count.status === "IN_PROGRESS";
  const cats = [...new Set(r.rows.map((x) => x.category!))];
  const fmt = (v: number) => String(Math.round(v * 1000) / 1000).replace(".", ",");
  const gap = r.rows.reduce((a, x) => (x.counted_quantity === null ? a : a + (Number(x.counted_quantity) - Number(x.expected_quantity)) * Number(x.avg_cost)), 0);

  return (
    <div className="animate-rise">
      <Link href="/inventaires" className="mb-4 inline-flex h-11 items-center gap-1.5 text-[14px] text-muted hover:text-ink"><ArrowLeft className="size-4" /> Retour aux inventaires</Link>
      <PageHeader title={`Inventaire du ${dateShort(new Date(count.created_at!))}${count.place ? ` · ${count.place}` : ""}`}
        description={open ? (count.place ? `Comptez seulement ce qui est dans « ${count.place} ». ` : "") + "Écrivez ce que vous comptez. Laissez vide ce que vous n'avez pas compté : cela ne changera rien." : <>Écart total par rapport au stock attendu : <b className={cn("num font-medium", gap < 0 ? "text-bad" : "text-ink")}>{mad(gap, { sign: true })}</b></>}
        actions={<Badge tone={open ? "accent" : "ok"}>{open ? "En cours" : "Validé"}</Badge>} />
      <PageForm action={saveCount} submit="Enregistrer et continuer plus tard" hidden={{ countId: id }} readOnly={!open}
        secondary={<Button type="submit" name="finish" value="1" variant="secondary">Valider l'inventaire</Button>}>
        <div className="space-y-5">
          {cats.map((c) => (
            <Card key={c} className="overflow-hidden">
              <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">{c}</h2>
              <ul>
                {r.rows.filter((x) => x.category === c).map((x) => {
                  const du = displayUnit(x.unit!);
                  const expected = Number(x.expected_quantity) / du.factor;
                  const counted = x.counted_quantity === null ? null : Number(x.counted_quantity) / du.factor;
                  const diff = counted === null ? null : counted - expected;
                  return (
                    <li key={x.id} className="flex items-center gap-4 border-b border-line/70 px-5 py-2.5 last:border-0">
                      <label htmlFor={`c_${x.id}`} className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{x.name}</span>
                        <span className="num text-[13.5px] text-muted">Attendu : {n(expected)} {du.label}</span>
                      </label>
                      {open ? (
                        <span className="flex items-center gap-2 text-[13.5px] text-muted">
                          <input id={`c_${x.id}`} name={`c_${x.id}`} defaultValue={counted === null ? "" : fmt(counted)} inputMode="decimal" placeholder="—" className={cn(inputCls, "num w-24 text-right")} />
                          <span className="w-12">{du.label}</span>
                        </span>
                      ) : (
                        <span className="num text-right text-[15px]">
                          {counted === null ? <span className="text-faint">non compté</span> : <>{n(counted)} {du.label}{diff !== 0 && <span className={cn("ml-2 font-semibold", diff! < 0 ? "text-bad" : "text-ok")}>{diff! > 0 ? "+" : "−"}{n(Math.abs(diff!))}</span>}</>}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>
      </PageForm>
    </div>
  );
}

import { sql } from "drizzle-orm";
import { Plus, Upload } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge, Card, Empty, LinkButton, PageHeader, Stat } from "@/components/ui/primitives";
import { dateLong, isoDate, mad, n, timeShort } from "@/lib/format";
import { getContext } from "@/server/context";
import { undoSale } from "./actions";

export const metadata = { title: "Ventes" };

const SOURCE: Record<string, string> = { MANUAL: "Saisie", CSV: "Import", POS: "Caisse" };

export default async function SalesPage({ searchParams }: PageProps<"/ventes">) {
  const sp = await searchParams;
  const today = isoDate(new Date());
  const day = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : today;
  const from = new Date(`${day}T00:00:00`);
  const to = new Date(from.getTime() + 864e5);
  const shift = (d: number) => isoDate(new Date(from.getTime() + d * 864e5 + 12 * 36e5));
  const { db, org } = await getContext("sales");

  const sales = await db.execute<Record<string, string | null>>(sql`
    SELECT s.id, s.total, s.sold_at, s.status, s.source,
      (SELECT string_agg((si.quantity::float)::text || ' × ' || mi.name, ', ' ORDER BY mi.name)
         FROM sale_items si JOIN menu_items mi ON mi.id = si.menu_item_id WHERE si.sale_id = s.id) AS items
    FROM sales s WHERE s.organization_id = ${org.id} AND s.sold_at >= ${from.toISOString()} AND s.sold_at < ${to.toISOString()}
    ORDER BY s.sold_at DESC`);
  const done = sales.rows.filter((s) => s.status === "COMPLETED");
  const total = done.reduce((a, s) => a + Number(s.total), 0);
  const byItem = await db.execute<{ name: string; qty: string; amount: string }>(sql`
    SELECT mi.name, SUM(si.quantity) AS qty, SUM(si.quantity * si.unit_price) AS amount
    FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN menu_items mi ON mi.id = si.menu_item_id
    WHERE s.organization_id = ${org.id} AND s.status = 'COMPLETED' AND s.sold_at >= ${from.toISOString()} AND s.sold_at < ${to.toISOString()}
    GROUP BY mi.name ORDER BY amount DESC`);

  return (
    <div className="animate-rise">
      <PageHeader title="Ventes" description={dateLong(from)}
        actions={<>
          <div className="flex h-12 items-center overflow-hidden rounded-full bg-surface shadow-card">
            <Link href={`/ventes?d=${shift(-1)}`} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Jour précédent">‹</Link>
            <span className="num px-1 text-[15px]">{day === today ? "Aujourd'hui" : day.split("-").reverse().join("/")}</span>
            {day < today ? <Link href={`/ventes?d=${shift(1)}`} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Jour suivant">›</Link> : <span className="w-10" />}
          </div>
          <LinkButton href="/ventes/import"><Upload className="size-4" /> Importer</LinkButton>
          <LinkButton href={`/ventes/saisie?d=${day}`} variant="primary"><Plus className="size-4" /> Saisir des ventes</LinkButton>
        </>} />

      <Card className="mb-5 grid grid-cols-3 gap-5 px-6 py-5">
        <Stat label="Chiffre du jour" value={mad(total)} />
        <Stat label="Tickets" value={n(done.length)} />
        <Stat label="Ticket moyen" value={done.length ? mad(total / done.length, { decimals: true }) : "—"} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden">
          <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[15px] font-medium">Tickets</h2>
          {sales.rows.length === 0 ? (
            <Empty title="Aucune vente ce jour" text="Saisissez les ventes du jour ou importez le journal de la caisse." />
          ) : (
            <ul>
              {sales.rows.map((s) => (
                <li key={s.id} className="flex items-center gap-4 border-b border-line/70 px-5 py-3 last:border-0">
                  <span className="num w-12 shrink-0 text-[15px] text-muted">{timeShort(new Date(s.sold_at!))}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px]">{s.items ?? "—"}</div>
                    <div className="mt-0.5 flex gap-1.5"><Badge>{SOURCE[s.source!] ?? s.source}</Badge>{s.status !== "COMPLETED" && <Badge tone="warn">Annulée</Badge>}</div>
                  </div>
                  <span className={s.status === "COMPLETED" ? "num text-[16px] font-semibold" : "num text-[16px] text-faint line-through"}>{mad(Number(s.total), { decimals: true })}</span>
                  {s.status === "COMPLETED" && <ActionButton action={undoSale.bind(null, s.id!)} label="Annuler" confirm="Annuler cette vente ? Le stock est remis." variant="ghost" />}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="self-start overflow-hidden">
          <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[15px] font-medium">Vendus ce jour</h2>
          {byItem.rows.length === 0 ? <Empty title="Rien pour l'instant" /> : (
            <ul>{byItem.rows.map((i) => (
              <li key={i.name} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2.5 text-[15px] last:border-0">
                <span className="min-w-0 truncate">{i.name}</span>
                <span className="num shrink-0 text-ink-2">{n(Number(i.qty))} · {mad(Number(i.amount))}</span>
              </li>))}</ul>
          )}
        </Card>
      </div>
    </div>
  );
}

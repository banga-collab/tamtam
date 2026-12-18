import { sql } from "drizzle-orm";
import { PrintButton } from "@/components/ui/page-form";
import { dateLong, mad, n } from "@/lib/format";
import { getContext } from "@/server/context";
import { CashCount } from "./cash-count";

export const metadata = { title: "Clôture de caisse" };

export default async function ClosingPage() {
  const { db, org, resto } = await getContext("sales");
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT
      count(*) FILTER (WHERE status = 'COMPLETED') AS tickets,
      COALESCE(SUM(total) FILTER (WHERE status = 'COMPLETED'), 0) AS total,
      COALESCE(SUM(total) FILTER (WHERE status = 'COMPLETED' AND payment_method = 'CASH'), 0) AS cash,
      COALESCE(SUM(total) FILTER (WHERE status = 'COMPLETED' AND payment_method = 'CARD'), 0) AS card,
      COALESCE(SUM(total) FILTER (WHERE status = 'COMPLETED' AND payment_method IS NULL), 0) AS other,
      COALESCE(SUM(total) FILTER (WHERE status = 'COMPLETED' AND order_type = 'EMPORTER'), 0) AS takeaway,
      count(*) FILTER (WHERE status = 'COMPLETED' AND discount_amount > 0) AS discounts,
      COALESCE(SUM(discount_amount) FILTER (WHERE status = 'COMPLETED'), 0) AS discount_total,
      count(*) FILTER (WHERE status <> 'COMPLETED') AS voided,
      COALESCE(SUM(total) FILTER (WHERE status <> 'COMPLETED'), 0) AS voided_total
    FROM sales WHERE organization_id = ${org.id} AND sold_at >= ${from.toISOString()}`);
  const t = r.rows[0];
  const top = await db.execute<{ name: string; q: string; v: string }>(sql`
    SELECT COALESCE(m.name, 'Article') AS name, SUM(i.quantity) AS q, SUM(i.quantity * i.unit_price) AS v
    FROM sale_items i JOIN sales s ON s.id = i.sale_id LEFT JOIN menu_items m ON m.id = i.menu_item_id
    WHERE s.organization_id = ${org.id} AND s.status = 'COMPLETED' AND s.sold_at >= ${from.toISOString()} GROUP BY 1 ORDER BY 3 DESC`);
  const row = (label: string, value: string, strong?: boolean) => (
    <p className={`flex items-center justify-between gap-3 border-b border-line/70 py-2.5 last:border-0 ${strong ? "text-[19px] font-semibold" : "text-[16px]"}`}><span>{label}</span><span className="num">{value}</span></p>
  );
  const m = (v: string | null) => mad(Number(v), { decimals: true });
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-[22px] font-semibold">Clôture de caisse</h1><p className="text-[15px] text-muted">{resto.name} · {dateLong(now)}</p></div>
        <span className="print:hidden"><PrintButton label="Imprimer" /></span>
      </div>
      <div className="rounded-2xl border border-line bg-surface px-5 py-2">
        {row("Total des ventes", m(t.total), true)}
        {row("Tickets", n(Number(t.tickets)))}
        {row("Espèces", m(t.cash))}
        {row("Carte", m(t.card))}
        {Number(t.other) > 0 && row("Ventes saisies ou importées (sans mode de paiement)", m(t.other))}
        {row("Dont à emporter", m(t.takeaway))}
        {row(`Remises accordées (${n(Number(t.discounts))})`, m(t.discount_total))}
        {row(`Tickets annulés (${n(Number(t.voided))})`, m(t.voided_total))}
      </div>
      <CashCount cashSales={Number(t.cash)} />
      {top.rows.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface px-5 py-3">
          <h2 className="mb-1 text-[17px] font-semibold">Articles vendus</h2>
          {top.rows.map((x) => <p key={x.name} className="flex justify-between gap-3 border-b border-line/70 py-2 text-[15.5px] last:border-0"><span><span className="num font-medium">{n(Number(x.q))} ×</span> {x.name}</span><span className="num">{mad(Number(x.v), { decimals: true })}</span></p>)}
        </div>
      )}
      <p className="text-[13.5px] text-muted">Le comptage du tiroir n'est pas enregistré : imprimez cette page pour le garder. La journée n'est pas verrouillée, les ventes restent possibles après la clôture.</p>
    </div>
  );
}

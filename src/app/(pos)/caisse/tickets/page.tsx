import { sql } from "drizzle-orm";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge } from "@/components/ui/primitives";
import { mad, timeShort } from "@/lib/format";
import { getContext } from "@/server/context";
import { voidTicket } from "../actions";

export const metadata = { title: "Tickets du jour" };

export default async function TicketsPage() {
  const { db, org } = await getContext("sales");
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT s.id, s.total, s.sold_at, s.status, s.source, s.payment_method, s.order_type, s.table_label, s.ticket_number, s.discount_amount, u.name AS cashier,
      (SELECT string_agg((i.quantity::float8)::text || ' × ' || COALESCE(m.name, 'Article'), ', ' ORDER BY m.name)
         FROM sale_items i LEFT JOIN menu_items m ON m.id = i.menu_item_id WHERE i.sale_id = s.id) AS items
    FROM sales s LEFT JOIN users u ON u.id = s.user_id
    WHERE s.organization_id = ${org.id} AND s.sold_at >= ${from.toISOString()} ORDER BY s.sold_at DESC LIMIT 300`);
  const PAY: Record<string, string> = { CASH: "Espèces", CARD: "Carte" };
  return (
    <div className="mx-auto max-w-3xl p-4">
      <h1 className="mb-3 text-[22px] font-semibold">Tickets du jour <span className="text-[16px] font-normal text-muted">· {r.rows.length}</span></h1>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        {r.rows.length === 0 ? <p className="px-5 py-10 text-center text-[16px] text-muted">Aucun ticket aujourd'hui.</p> : (
          <ul>
            {r.rows.map((s) => {
              const off = s.status !== "COMPLETED";
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line/70 px-4 py-3 last:border-0">
                  <div className="num w-14 text-[18px] font-semibold text-muted">{s.ticket_number ? `n° ${s.ticket_number}` : "—"}</div>
                  <div className="min-w-0 flex-1 basis-56">
                    <div className={`text-[15.5px] ${off ? "text-muted line-through" : ""}`}>{s.items}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13.5px] text-muted">
                      {timeShort(new Date(s.sold_at!))}
                      {s.payment_method && <Badge>{PAY[s.payment_method] ?? s.payment_method}</Badge>}
                      {s.order_type === "EMPORTER" && <Badge>À emporter</Badge>}
                      {s.table_label && <Badge>Table {s.table_label}</Badge>}
                      {Number(s.discount_amount) > 0 && <Badge tone="warn">Remise −{mad(Number(s.discount_amount), { decimals: true })}</Badge>}
                      {s.source !== "POS" && <Badge>{s.source === "CSV" ? "Import" : "Saisie"}</Badge>}
                      {off && <Badge tone="warn">Annulé</Badge>}
                      {s.cashier && <span>· {s.cashier}</span>}
                    </div>
                  </div>
                  <div className={`num text-[18px] font-semibold ${off ? "text-muted line-through" : ""}`}>{mad(Number(s.total), { decimals: true })}</div>
                  {!off && <ActionButton action={voidTicket.bind(null, s.id!)} label="Annuler" confirm="Annuler ce ticket ?" variant="ghost" size="md" />}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

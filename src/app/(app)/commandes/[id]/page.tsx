import { sql } from "drizzle-orm";
import { ArrowLeft, MessageCircle } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PageForm, PrintButton } from "@/components/ui/page-form";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { dateShort, mad, n } from "@/lib/format";
import { getContext } from "@/server/context";
import { cancelOrder, receiveOrder } from "../actions";
import { PO_STATUS } from "@/lib/labels";
import { waLink } from "@/lib/whatsapp";

export const metadata = { title: "Commande" };

export default async function OrderPage({ params }: PageProps<"/commandes/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { db, org, resto } = await getContext("purchases");
  const head = await db.execute<Record<string, string | null>>(sql`
    SELECT o.*, o.expected_at::text AS expected, s.name AS supplier, s.phone, s.contact_name FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id
    WHERE o.id = ${id} AND o.organization_id = ${org.id}`);
  const o = head.rows[0];
  if (!o) notFound();
  const lines = await db.execute<Record<string, string | null>>(sql`
    SELECT i.id, i.quantity, i.unit_price, p.name, p.purchase_unit_label AS pack,
      COALESCE((SELECT SUM(g.received_quantity) FROM goods_receipt_items g WHERE g.purchase_order_item_id = i.id), 0) AS received
    FROM purchase_order_items i JOIN products p ON p.id = i.product_id WHERE i.purchase_order_id = ${id} ORDER BY p.name`);
  const st = PO_STATUS[o.status!];
  const open = o.status === "SUBMITTED" || o.status === "PARTIALLY_RECEIVED" || o.status === "DRAFT";
  const total = lines.rows.reduce((a, l) => a + Number(l.quantity) * Number(l.unit_price), 0);
  // Ready-made order message for the supplier; the person sends it from WhatsApp.
  const qtyText = (v: string | null) => String(Number(v)).replace(".", ",");
  const message = [
    `Bonjour${o.contact_name ? ` ${o.contact_name}` : ""},`,
    "",
    `Commande ${o.number} de ${resto.name} :`,
    ...lines.rows.map((l) => `- ${qtyText(l.quantity)} × ${l.pack} ${l.name}`),
    "",
    ...(o.expected ? [`Livraison souhaitée le ${dateShort(o.expected).replace(/\.$/, "")}.`] : []),
    ...(o.notes ? [`Remarque : ${o.notes}`] : []),
    "Merci de confirmer la commande.",
  ].join("\n");
  const wa = waLink(o.phone, message);
  const price = (v: string | null) => String(Number(v)).replace(".", ",");

  return (
    <div className="animate-rise">
      <Link href="/commandes" className="mb-4 inline-flex h-9 items-center gap-1.5 text-[14px] text-muted hover:text-ink print:hidden"><ArrowLeft className="size-4" /> Retour aux commandes</Link>
      <PageHeader
        title={`Commande ${o.number}`}
        description={<>{resto.name} → <b className="font-medium text-ink">{o.supplier}</b>{o.contact_name ? ` (${o.contact_name}${o.phone ? `, ${o.phone}` : ""})` : ""} · {dateShort(new Date(o.created_at!))}{o.expected ? ` · livraison prévue le ${dateShort(o.expected)}` : ""}</>}
        actions={<span className="flex items-center gap-2 print:hidden"><Badge tone={st.tone}>{st.label}</Badge>
          {open && (wa
            ? <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#1f9d55] px-4 text-[15px] font-semibold text-white hover:bg-[#1a8a4a] active:opacity-90"><MessageCircle className="size-5" /> Envoyer par WhatsApp</a>
            : <Link href="/fournisseurs" className="inline-flex h-11 items-center gap-2 rounded-lg border border-line px-4 text-[14px] text-muted hover:text-ink"><MessageCircle className="size-4" /> Ajouter le téléphone du fournisseur pour WhatsApp</Link>)}
          <PrintButton />{o.status === "SUBMITTED" && <ActionButton action={cancelOrder.bind(null, id)} label="Annuler la commande" confirm="Annuler cette commande ?" variant="ghost" size="md" />}</span>}
      />
      {o.notes && <p className="mb-4 text-[15px] text-ink-2">Remarque : {o.notes}</p>}

      <PageForm action={receiveOrder} submit="Valider la réception" hidden={{ orderId: id }} readOnly={!open}
        secondary={open ? <label className="flex items-center gap-2 text-[14px] text-ink-2 print:hidden">N° du bon de livraison <input name="reference" className={cn(inputCls, "w-36")} /></label> : undefined}>
        <Card className="overflow-hidden">
          <ul>
            {lines.rows.map((l) => {
              const left = Math.max(0, Number(l.quantity) - Number(l.received));
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line/70 px-5 py-3 last:border-0">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="text-[15px] font-medium">{l.name}</div>
                    <div className="num text-[13.5px] text-muted">Commandé : {n(Number(l.quantity))} × {l.pack} à {mad(Number(l.unit_price), { decimals: true })} · déjà reçu : {n(Number(l.received))}</div>
                  </div>
                  {open ? (
                    <>
                      <label className="flex items-center gap-2 text-[13.5px] text-muted print:hidden">Reçu
                        <input name={`r_${l.id}`} defaultValue={left ? String(left).replace(".", ",") : ""} placeholder="0" inputMode="decimal" aria-label={`Colis reçus de ${l.name}`} className={cn(inputCls, "num w-20 text-right")} />
                      </label>
                      <label className="flex items-center gap-2 text-[13.5px] text-muted print:hidden">Prix du colis
                        <input name={`p_${l.id}`} defaultValue={price(l.unit_price)} inputMode="decimal" aria-label={`Prix du colis de ${l.name}`} className={cn(inputCls, "num w-28 text-right")} />
                      </label>
                    </>
                  ) : null}
                  <div className="num w-28 text-right text-[15px] font-semibold">{mad(Number(l.quantity) * Number(l.unit_price), { decimals: true })}</div>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-between border-t border-line bg-subtle/50 px-5 py-3 text-[15px] font-semibold"><span>Total commandé</span><span className="num">{mad(total, { decimals: true })}</span></div>
        </Card>
      </PageForm>
    </div>
  );
}

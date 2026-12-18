import { sql } from "drizzle-orm";
import { Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import { mad } from "@/lib/format";
import { getContext } from "@/server/context";
import { SupplierForm } from "./supplier-ui";

export const metadata = { title: "Fournisseurs" };

export default async function SuppliersPage() {
  const { db, org } = await getContext("purchases");
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT s.*, (SELECT count(*)::int FROM products p WHERE p.preferred_supplier_id = s.id AND p.is_active) AS products,
      COALESCE((SELECT SUM(i.received_quantity * i.unit_price) FROM goods_receipt_items i JOIN goods_receipts g ON g.id = i.goods_receipt_id
                WHERE g.supplier_id = s.id AND g.status = 'VALIDATED' AND g.received_at >= now() - interval '30 days'), 0) AS bought
    FROM suppliers s WHERE s.organization_id = ${org.id} ORDER BY s.name`);
  return (
    <div className="animate-rise">
      <PageHeader title="Fournisseurs" description={`${r.rows.length} fournisseurs`} actions={<SupplierForm />} />
      <Card className="overflow-hidden">
        {r.rows.length === 0 ? (
          <Empty title="Aucun fournisseur" text="Ajoutez vos fournisseurs pour passer des commandes et suivre vos achats." />
        ) : (
          <ul>
            {r.rows.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line/70 px-5 py-3.5 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-medium">{s.name}</div>
                  <div className="text-[13.5px] text-muted">
                    {[s.contact_name, s.phone, s.payment_terms, `livre en ${s.lead_time_days} j`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="text-right">
                  <div className="num text-[15px] font-semibold">{mad(Number(s.bought))}</div>
                  <div className="text-[13px] text-muted">reçus sur 30 jours · {s.products} produits</div>
                </div>
                <div className="flex items-center gap-1">
                  <SupplierForm s={{ id: s.id!, name: s.name!, contactName: s.contact_name ?? "", phone: s.phone ?? "", email: s.email ?? "", paymentTerms: s.payment_terms ?? "", leadTimeDays: String(s.lead_time_days), notes: s.notes ?? "" }} />
                  <LinkButton href={`/commandes/nouvelle?f=${s.id}`} size="sm">Commander</LinkButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

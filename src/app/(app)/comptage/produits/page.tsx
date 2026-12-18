import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { sql } from "drizzle-orm";
import { PageForm } from "@/components/ui/page-form";
import { Card, PageHeader } from "@/components/ui/primitives";
import { mad } from "@/lib/format";
import { getContext } from "@/server/context";
import { saveQuickList } from "../actions";

export const metadata = { title: "Produits du comptage rapide" };

export default async function QuickListPage() {
  const { db, org } = await getContext("stock");
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT p.id, p.name, p.quick_count, c.name AS category, c.sort_order,
      COALESCE((SELECT -SUM(m.total_cost) FROM stock_movements m WHERE m.product_id = p.id AND m.type IN ('SALES_CONSUMPTION','MANUAL_CONSUMPTION','PRODUCTION_CONSUMPTION') AND m.occurred_at >= now() - interval '30 days'), 0) AS spent
    FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.organization_id = ${org.id} AND p.is_active ORDER BY c.sort_order, p.name`);
  const cats = [...new Set(r.rows.map((x) => x.category!))];
  return (
    <div className="animate-rise">
      <Link href="/comptage" className="mb-4 inline-flex h-11 items-center gap-1.5 text-[15px] text-muted hover:text-ink"><ArrowLeft className="size-4" /> Retour au comptage</Link>
      <PageHeader title="Produits à compter souvent" description="Cochez les produits chers ou qui disparaissent facilement. Une dizaine suffit." />
      <PageForm action={saveQuickList} submit="Enregistrer">
        <div className="space-y-5">
          {cats.map((c) => (
            <Card key={c} className="overflow-hidden">
              <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">{c}</h2>
              <ul className="grid sm:grid-cols-2">
                {r.rows.filter((x) => x.category === c).map((p) => (
                  <li key={p.id} className="border-b border-line/70">
                    <label className="flex min-h-14 cursor-pointer items-center gap-3.5 px-5 py-2 active:bg-subtle">
                      <input type="checkbox" name={`k_${p.id}`} defaultChecked={String(p.quick_count) === "true" || String(p.quick_count) === "t"} className="size-6 shrink-0 accent-[#0f7b5f]" />
                      <span className="min-w-0 flex-1 text-[15.5px]">{p.name}</span>
                      {Number(p.spent) > 0 && <span className="num text-[13px] text-muted">{mad(Number(p.spent))} / mois</span>}
                    </label>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </PageForm>
    </div>
  );
}

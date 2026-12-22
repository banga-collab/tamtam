import { asc, eq, sql } from "drizzle-orm";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Empty, PageHeader } from "@/components/ui/primitives";
import { categories } from "@/db/schema";
import { dateShort } from "@/lib/format";
import { getContext } from "@/server/context";
import { listPlaces } from "@/domain/stock-places";
import { NewCount } from "./count-ui";

export const metadata = { title: "Inventaires" };

export default async function CountsPage() {
  const { db, org } = await getContext("stock");
  const cats = await db.select({ id: categories.id, name: categories.name }).from(categories).where(eq(categories.organizationId, org.id)).orderBy(asc(categories.sortOrder));
  const places = await listPlaces(db, org.id);
  const r = await db.execute<Record<string, string | null>>(sql`
    SELECT c.id, c.status, c.created_at, cat.name AS category, u.name AS by_name, CASE WHEN c.one_location THEN pl.name END AS place,
      (SELECT count(*)::int FROM inventory_count_items i WHERE i.inventory_count_id = c.id) AS lines,
      (SELECT count(*)::int FROM inventory_count_items i WHERE i.inventory_count_id = c.id AND i.counted_quantity IS NOT NULL) AS counted
    FROM inventory_counts c LEFT JOIN categories cat ON cat.id = c.category_id LEFT JOIN users u ON u.id = c.started_by LEFT JOIN locations pl ON pl.id = c.location_id
    WHERE c.organization_id = ${org.id} ORDER BY c.created_at DESC LIMIT 50`);
  return (
    <div className="animate-rise">
      <PageHeader title="Inventaires" description="Comptez tout le stock, une famille ou un seul lieu. Le logiciel corrige les écarts quand vous validez." actions={<NewCount categories={cats} places={places} />} />
      <Card className="overflow-hidden">
        {r.rows.length === 0 ? (
          <Empty title="Aucun inventaire" text="Faites un inventaire régulièrement, par exemple chaque fin de mois." />
        ) : (
          <ul>
            {r.rows.map((c) => (
              <li key={c.id} className="border-b border-line/70 last:border-0">
                <Link href={`/inventaires/${c.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-subtle/50">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[16px] font-medium">
                      Inventaire du {dateShort(new Date(c.created_at!))}
                      <Badge tone={c.status === "APPROVED" ? "ok" : "accent"}>{c.status === "APPROVED" ? "Validé" : "En cours"}</Badge>
                    </div>
                    <div className="text-[13.5px] text-muted">{c.category ?? "Tout le stock"}{c.place ? ` · ${c.place} seulement` : ""} · {c.counted} produits comptés sur {c.lines}{c.by_name ? ` · ${c.by_name}` : ""}</div>
                  </div>
                  <ChevronRight className="size-4 text-faint" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

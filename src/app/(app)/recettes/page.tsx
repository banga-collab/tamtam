import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Empty, PageHeader } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { mad, pct } from "@/lib/format";
import { getContext } from "@/server/context";
import { listMenu } from "@/server/menu";
import { AddRecipe } from "./recipe-ui";

export const metadata = { title: "Recettes et menu" };

export default async function RecipesPage() {
  const { db, org } = await getContext("recipes");
  const rows = await listMenu(db, org.id);
  const cats = [...new Set(rows.filter((r) => !r.isSub).map((r) => r.category))];
  const groups = [...cats.map((c) => ({ name: c, items: rows.filter((r) => !r.isSub && r.category === c) })), { name: "Préparations (pâtes, sauces…)", items: rows.filter((r) => r.isSub) }].filter((g) => g.items.length);
  return (
    <div className="animate-rise">
      <PageHeader title="Recettes et menu" description="Le coût de chaque plat est calculé avec le prix d'achat actuel des ingrédients." actions={<AddRecipe categories={cats} />} />
      {groups.length === 0 ? (
        <Card><Empty title="Aucun plat" text="Ajoutez vos plats, puis leurs ingrédients : chaque vente retirera le bon stock." /></Card>
      ) : (
        <div className="space-y-5">
          {groups.map((g) => (
            <Card key={g.name} className="overflow-hidden">
              <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">{g.name}</h2>
              <ul>
                {g.items.map((r) => (
                  <li key={r.recipeId} className="border-b border-line/70 last:border-0">
                    <Link href={`/recettes/${r.recipeId}`} className="flex items-center gap-4 px-5 py-3 hover:bg-subtle/50">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[15.5px] font-medium">{r.name}{!r.isActive && <Badge>Retiré de la carte</Badge>}{r.lines === 0 && <Badge tone="warn">Sans ingrédients</Badge>}</div>
                        <div className="num text-[13.5px] text-muted">{r.cost !== null ? `Coût ${mad(r.cost, { decimals: true })}` : "Coût inconnu"}{r.isSub ? " par portion" : ` · vendu ${mad(r.price, { decimals: true })}`}</div>
                      </div>
                      {r.margin !== null && (
                        <div className="text-right">
                          <div className={cn("num text-[16px] font-semibold", r.margin < 50 ? "text-bad" : r.margin < 65 ? "text-warn" : "text-ok")}>{pct(r.margin, 0)}</div>
                          <div className="text-[12.5px] text-muted">de marge</div>
                        </div>
                      )}
                      <ChevronRight className="size-4 text-faint" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

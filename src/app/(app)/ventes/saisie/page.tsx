import { and, asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PageForm } from "@/components/ui/page-form";
import { Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import { menuItems } from "@/db/schema";
import { isoDate, mad } from "@/lib/format";
import { getContext } from "@/server/context";
import { enterSales } from "../actions";

export const metadata = { title: "Saisir des ventes" };

export default async function EnterSalesPage({ searchParams }: PageProps<"/ventes/saisie">) {
  const sp = await searchParams;
  const today = isoDate(new Date());
  const day = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) && sp.d <= today ? sp.d : today;
  const { db, org } = await getContext("sales");
  const menu = await db.select().from(menuItems).where(and(eq(menuItems.organizationId, org.id), eq(menuItems.isActive, true))).orderBy(asc(menuItems.menuCategory), asc(menuItems.name));
  const cats = [...new Set(menu.map((m) => m.menuCategory))];
  return (
    <div className="animate-rise">
      <Link href={`/ventes?d=${day}`} className="mb-4 inline-flex h-11 items-center gap-1.5 text-[14px] text-muted hover:text-ink"><ArrowLeft className="size-4" /> Retour aux ventes</Link>
      <PageHeader title="Saisir des ventes" description="Indiquez combien de chaque article a été vendu. Les ingrédients sortent du stock tout seuls." />
      {menu.length === 0 ? (
        <Card><Empty title="La carte est vide" text="Ajoutez d'abord vos plats." action={<LinkButton href="/recettes" variant="primary">Aller aux recettes</LinkButton>} /></Card>
      ) : (
        <PageForm action={enterSales} submit="Enregistrer les ventes"
          secondary={<label className="flex items-center gap-2 text-[14px] text-ink-2">Date <input type="date" name="date" defaultValue={day} max={today} className={cn(inputCls, "w-44")} /></label>}>
          <div className="space-y-5">
            {cats.map((c) => (
              <Card key={c} className="overflow-hidden">
                <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[14px] font-medium">{c}</h2>
                <ul className="grid sm:grid-cols-2">
                  {menu.filter((m) => m.menuCategory === c).map((m) => (
                    <li key={m.id} className="flex items-center gap-3 border-b border-line/70 px-5 py-2.5 sm:odd:border-r">
                      <label htmlFor={`q_${m.id}`} className="min-w-0 flex-1">
                        <span className="block truncate text-[15px]">{m.name}</span>
                        <span className="num text-[13px] text-muted">{mad(Number(m.sellingPrice), { decimals: true })}</span>
                      </label>
                      <input id={`q_${m.id}`} name={`q_${m.id}`} inputMode="numeric" placeholder="0" className={cn(inputCls, "num w-20 text-right")} />
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        </PageForm>
      )}
    </div>
  );
}

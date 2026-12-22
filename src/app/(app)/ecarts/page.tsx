import Link from "next/link";
import { Badge, Card, Empty, LinkButton, PageHeader, Stat } from "@/components/ui/primitives";
import { displayUnit } from "@/domain/stock-ops";
import { gapReport } from "@/domain/stock-insights";
import { cn } from "@/lib/cn";
import { isoDate, mad, monthLabel, n, pct } from "@/lib/format";
import { getContext } from "@/server/context";

export const metadata = { title: "Écarts de stock" };
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export default async function GapsPage({ searchParams }: PageProps<"/ecarts">) {
  const sp = await searchParams;
  const now = new Date();
  const month = typeof sp.m === "string" && /^\d{4}-\d{2}$/.test(sp.m) ? new Date(Number(sp.m.slice(0, 4)), Number(sp.m.slice(5)) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const prev = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const { db, org } = await getContext("stock");
  const g = await gapReport(db, org.id, month, next);
  const q = (v: number, unit: string) => { const du = displayUnit(unit); return `${n(Math.abs(v) / du.factor)} ${du.label}`; };

  return (
    <div className="animate-rise">
      <PageHeader title="Écarts de stock" description="Ce que les comptages ont trouvé en moins, ou en plus, par rapport à ce que le logiciel attendait."
        actions={
          <div className="flex h-12 items-center overflow-hidden rounded-full bg-surface shadow-card">
            <Link href={`/ecarts?m=${ym(prev)}`} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Mois précédent">‹</Link>
            <span className="px-1 text-[15px]">{monthLabel(month)}</span>
            {isoDate(next) <= isoDate(now) ? <Link href={`/ecarts?m=${ym(next)}`} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Mois suivant">›</Link> : <span className="w-12" />}
          </div>} />

      <Card className="mb-5 grid grid-cols-2 gap-5 px-6 py-5 sm:grid-cols-4">
        <Stat label="Manquant" value={mad(g.missing)} tone={g.missing > 0 ? "bad" : undefined} sub="trouvé en moins" />
        <Stat label="En trop" value={mad(g.surplus)} sub="trouvé en plus" />
        <Stat label="Pertes déclarées" value={mad(g.declaredLoss)} sub="jeté, cassé" />
        <Stat label="Produits comptés" value={n(g.productsCounted)} sub="ce mois" />
      </Card>

      <Card className="overflow-hidden">
        {g.rows.length === 0 ? (
          <Empty title={g.productsCounted > 0 ? "Aucun écart ce mois" : "Aucun comptage ce mois"} text={g.productsCounted > 0 ? "Tout ce qui a été compté correspondait au stock attendu." : "Les écarts apparaissent après un comptage rapide ou un inventaire."}
            action={<LinkButton href="/comptage" variant="primary">Faire un comptage rapide</LinkButton>} />
        ) : (
          <ul>
            {g.rows.map((x) => (
              <li key={x.productId} className="border-b border-line/70 last:border-0">
                <Link href={`/produits/${x.productId}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-subtle/50">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2 text-[16px] font-medium">{x.name}
                      {x.monthsShort >= 2 && <Badge tone="bad">{x.monthsShort}e mois de suite</Badge>}
                    </div>
                    <div className="num text-[14px] text-muted">
                      {x.gapQty < 0 ? "Il manque" : "En trop :"} {q(x.gapQty, x.unit)}
                      {x.usedQty > 0 && <> · utilisé d'après les ventes : {q(x.usedQty, x.unit)}</>}
                      {x.lossValue > 0 && <> · pertes déclarées : {mad(x.lossValue)}</>}
                    </div>
                  </div>
                  {x.gapPct !== null && x.gapQty < 0 && <span className={cn("num text-[15px]", Math.abs(x.gapPct) >= 5 ? "font-semibold text-bad" : "text-muted")}>{pct(Math.abs(x.gapPct), 0)} en plus des ventes</span>}
                  <span className={cn("num w-28 text-right text-[17px] font-semibold", x.gapValue < 0 ? "text-bad" : "text-ok")}>{mad(x.gapValue, { sign: true })}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="mt-4 max-w-3xl text-[15px] leading-6 text-muted">
        Un manque vient d'une recette trop juste (on met plus de café que prévu), d'une perte non déclarée, d'une vente non saisie, ou d'un vol.
        « En trop » vient souvent d'une livraison non saisie. Valeurs au prix d'achat moyen.
      </p>
    </div>
  );
}

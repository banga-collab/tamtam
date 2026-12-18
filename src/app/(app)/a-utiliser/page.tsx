import Link from "next/link";
import { Badge, Card, Empty, PageHeader, Segmented, Stat } from "@/components/ui/primitives";
import { displayUnit } from "@/domain/stock-ops";
import { expiringLots } from "@/domain/stock-insights";
import { dateShort, mad, n } from "@/lib/format";
import { getContext } from "@/server/context";

export const metadata = { title: "À utiliser en premier" };

export default async function UseFirstPage({ searchParams }: PageProps<"/a-utiliser">) {
  const sp = await searchParams;
  const all = sp.v === "tout";
  const { db, org } = await getContext("stock");
  const lots = await expiringLots(db, org.id);
  const shown = all ? lots : lots.filter((l) => l.daysLeft <= 7);
  const late = lots.filter((l) => l.daysLeft < 0);
  const soon = lots.filter((l) => l.daysLeft >= 0 && l.daysLeft <= 3);
  const tag = (d: number) => d < 0 ? <Badge tone="bad">Date dépassée</Badge> : d === 0 ? <Badge tone="bad">Aujourd'hui</Badge> : d === 1 ? <Badge tone="warn">Demain</Badge> : d <= 3 ? <Badge tone="warn">Dans {d} jours</Badge> : <Badge>Dans {d} jours</Badge>;
  return (
    <div className="animate-rise">
      <PageHeader title="À utiliser en premier" description="Les produits qui ont une date limite, le plus urgent en haut."
        actions={<Segmented active={all ? "tout" : "7"} items={[{ key: "7", label: "7 jours", href: "/a-utiliser" }, { key: "tout", label: "Tout", href: "/a-utiliser?v=tout" }]} />} />
      <Card className="mb-5 grid grid-cols-2 gap-5 px-6 py-5">
        <Stat label="Date dépassée" value={mad(late.reduce((a, l) => a + l.value, 0))} tone={late.length ? "bad" : undefined} sub={`${late.length} produit${late.length > 1 ? "s" : ""}`} />
        <Stat label="À utiliser sous 3 jours" value={mad(soon.reduce((a, l) => a + l.value, 0))} tone={soon.length ? "warn" : undefined} sub={`${soon.length} produit${soon.length > 1 ? "s" : ""}`} />
      </Card>
      <Card className="overflow-hidden">
        {shown.length === 0 ? (
          <Empty title={lots.length ? "Rien d'urgent cette semaine" : "Aucune date enregistrée"} text="La date limite se saisit dans « Achat rapide » pour les produits frais, et se calcule toute seule pour les préparations." />
        ) : (
          <ul>
            {shown.map((l) => {
              const du = displayUnit(l.unit);
              return (
                <li key={l.lotId} className="border-b border-line/70 last:border-0">
                  <Link href={`/produits/${l.productId}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-subtle/50">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[16px] font-medium">{l.name}{tag(l.daysLeft)}</div>
                      <div className="num text-[13.5px] text-muted">Environ {n(l.remaining / du.factor)} {du.label} · avant le {dateShort(l.expiryDate)}</div>
                    </div>
                    <span className="num text-[16px] font-semibold">{mad(l.value)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="mt-4 max-w-3xl text-[14px] leading-6 text-muted">Les quantités sont estimées : le logiciel suppose que le plus ancien est utilisé en premier. Un produit périmé se déclare dans « Pertes ».</p>
    </div>
  );
}

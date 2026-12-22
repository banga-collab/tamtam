import Link from "next/link";
import { ActionButton } from "@/components/ui/panel-form";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui/primitives";
import { undoMovement } from "../produits/actions";
import { cn } from "@/lib/cn";
import { mad, qty, timeShort } from "@/lib/format";
import { getContext } from "@/server/context";
import { listMovements, listProducts, MOVEMENT_LABEL, PAGE_SIZE } from "@/server/stock";

export const metadata = { title: "Historique" };

const KINDS = [
  { key: "", label: "Tout" },
  { key: "in", label: "Entrées" },
  { key: "out", label: "Ventes et utilisation" },
  { key: "loss", label: "Pertes et casse" },
  { key: "fix", label: "Corrections" },
];

export default async function MouvementsPage({ searchParams }: PageProps<"/mouvements">) {
  const sp = await searchParams;
  const kind = typeof sp.kind === "string" ? sp.kind : "";
  const productId = typeof sp.p === "string" && /^[0-9a-f-]{36}$/i.test(sp.p) ? sp.p : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const { db, org } = await getContext("stock");

  const { rows, total } = await listMovements(db, org.id, { kind, productId, page });
  const product = productId ? (await listProducts(db, org.id, { id: productId }))[0] : undefined;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: Record<string, string>) => {
    const s = new URLSearchParams({ ...(kind && { kind }), ...(productId && { p: productId }), ...p });
    for (const [k, v] of [...s]) if (!v) s.delete(k);
    const str = s.toString();
    return str ? `/mouvements?${str}` : "/mouvements";
  };

  // Group by day so the list reads like a journal.
  const groups = new Map<string, typeof rows>();
  for (const m of rows) {
    const key = m.at.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }

  return (
    <div className="animate-rise">
      <PageHeader
        title="Historique"
        description={product ? `Mouvements de « ${product.name} »` : "Tout ce qui entre et sort du stock. Aucune ligne ne peut être effacée."}
        actions={product ? <LinkButton href={href({ p: "" })}>Voir tous les produits</LinkButton> : undefined}
      />

      <div className="mb-4 flex gap-1 overflow-x-auto">
        {KINDS.map((k) => (
          <Link key={k.key} href={href({ kind: k.key, page: "" })} className={cn("h-11 whitespace-nowrap rounded-full px-4 text-[16px] leading-[44px]", kind === k.key ? "bg-accent-soft font-semibold text-accent-ink" : "text-ink-2 hover:bg-subtle")}>
            {k.label}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Card><Empty title="Aucun mouvement" text="Rien ne correspond à ce filtre." action={<LinkButton href="/mouvements">Tout afficher</LinkButton>} /></Card>
      ) : (
        <div className="space-y-5">
          {[...groups].map(([day, items]) => (
            <Card key={day} className="overflow-hidden">
              <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[15px] font-medium first-letter:uppercase">{day}</h2>
              <ul>
                {items.map((m) => {
                  const meta = MOVEMENT_LABEL[m.type] ?? { label: m.type, tone: "neutral" as const };
                  return (
                    <li key={m.id} className="flex items-center gap-4 border-b border-line/70 px-5 py-3 last:border-0">
                      <span className="num w-12 shrink-0 text-[15px] text-muted">{timeShort(m.at)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`/produits/${m.productId}`} className="truncate text-[16px] font-medium hover:underline">{m.product}</Link>
                          <Badge tone={meta.tone}>{meta.label}</Badge>{m.cancelled && <Badge tone="warn">Annulé</Badge>}
                        </div>
                        {(m.notes || m.reference || m.user || m.place) && (
                          <div className="truncate font-sans text-[14px] text-muted">{[m.place, m.notes || m.reference, m.user].filter(Boolean).join(" · ")}</div>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className={cn("num text-[16px] font-semibold", m.quantity > 0 ? "text-ok" : "text-ink")}>{m.quantity > 0 ? "+" : "−"}{qty(Math.abs(m.quantity), m.unit)}</div>
                        <div className="num text-[13px] text-muted">{mad(Math.abs(m.totalCost))}</div>
                      </div>
                      {m.cancellable && <ActionButton action={undoMovement.bind(null, m.id)} label="Annuler" confirm="Annuler ?" variant="ghost" size="md" />}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>
      )}

      {pages > 1 && (
        <div className="mt-6 flex items-center justify-between">
          <span className="text-[15px] text-muted">Page {page} sur {pages} · {total} mouvements</span>
          <div className="flex gap-2">
            {page > 1 && <LinkButton href={href({ page: String(page - 1) })}>Précédent</LinkButton>}
            {page < pages && <LinkButton href={href({ page: String(page + 1) })}>Suivant</LinkButton>}
          </div>
        </div>
      )}
    </div>
  );
}

import { and, asc, desc, eq, gte, ilike, isNotNull, lt, or } from "drizzle-orm";
import { ChevronLeft, ChevronRight, Repeat, Search } from "lucide-react";
import Link from "next/link";
import { Badge, Card, CardHeader, Empty, LinkButton, PageHeader, td, th } from "@/components/ui/primitives";
import { expenseCategories, expenses } from "@/db/schema";
import { cn } from "@/lib/cn";
import { dateShort, isoDate, mad, monthLabel, pct } from "@/lib/format";
import { getContext } from "@/server/context";
import { ActionButton } from "@/components/ui/panel-form";
import { recurringExpenses } from "@/db/schema";
import { generateRecurringExpenses } from "@/server/recurring";
import { stopRecurring } from "./actions";
import { AddExpense, AddRecurring, DeleteExpense, EditExpense } from "./expense-ui";

export const metadata = { title: "Charges" };

const FREQ: Record<string, string> = { ONE_OFF: "Ponctuelle", DAILY: "Quotidienne", WEEKLY: "Hebdo", MONTHLY: "Mensuelle" };

function parseMonth(m: unknown) {
  const now = new Date();
  if (typeof m === "string" && /^\d{4}-\d{2}$/.test(m)) {
    const [y, mo] = m.split("-").map(Number);
    return new Date(y, mo - 1, 1);
  }
  return new Date(now.getFullYear(), now.getMonth(), 1);
}
const ym = (d: Date) => isoDate(d).slice(0, 7);

export default async function ChargesPage({ searchParams }: PageProps<"/charges">) {
  const sp = await searchParams;
  const month = parseMonth(sp.m);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const prev = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const cat = typeof sp.cat === "string" ? sp.cat : "";
  const { db, org } = await getContext("finance");

  // Monthly templates (loyer, abonnements…) create their charge by themselves.
  await generateRecurringExpenses(db, org.id);
  const templates = await db.select().from(recurringExpenses).where(and(eq(recurringExpenses.organizationId, org.id), eq(recurringExpenses.isActive, true))).orderBy(asc(recurringExpenses.dayOfMonth));
  const cats = await db.select().from(expenseCategories).where(eq(expenseCategories.organizationId, org.id)).orderBy(asc(expenseCategories.sortOrder));
  const all = await db
    .select({ e: expenses, catName: expenseCategories.name, catKind: expenseCategories.kind })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
    .where(and(eq(expenses.organizationId, org.id), gte(expenses.expenseDate, isoDate(month)), lt(expenses.expenseDate, isoDate(next))))
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));
  const filtered = await db
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(
      eq(expenses.organizationId, org.id), gte(expenses.expenseDate, isoDate(month)), lt(expenses.expenseDate, isoDate(next)),
      q ? ilike(expenses.label, `%${q}%`) : undefined, cat ? eq(expenses.categoryId, cat) : undefined,
    ));
  const keep = new Set(filtered.map((f) => f.id));
  const rows = all.filter((r) => keep.has(r.e.id));

  // Maintenance history, all months: every charge with an equipment, plus the « Entretien & réparations » category.
  const maint = await db
    .select({ id: expenses.id, item: expenses.maintenanceItem, label: expenses.label, amount: expenses.amount, date: expenses.expenseDate })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
    .where(and(eq(expenses.organizationId, org.id), or(isNotNull(expenses.maintenanceItem), eq(expenseCategories.key, "MAINTENANCE"))))
    .orderBy(desc(expenses.expenseDate));
  const maintGroups = [...maint.reduce((m, x) => {
    const k = x.item?.trim() || "Sans équipement précisé";
    const g = m.get(k) ?? { name: k, total: 0, rows: [] as typeof maint };
    g.total += Number(x.amount); g.rows.push(x); m.set(k, g);
    return m;
  }, new Map<string, { name: string; total: number; rows: typeof maint }>()).values()].sort((a, b) => b.total - a.total);
  const maintItems = [...new Set(maint.map((x) => x.item?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "fr"));

  const total = all.reduce((a, r) => a + Number(r.e.amount), 0);
  const fixed = all.filter((r) => r.catKind === "FIXED").reduce((a, r) => a + Number(r.e.amount), 0);
  const today = new Date();
  const isCurrent = ym(month) === ym(today);
    const byCat = cats
    .map((c) => ({ ...c, total: all.filter((r) => r.e.categoryId === c.id).reduce((a, r) => a + Number(r.e.amount), 0) }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);
  const href = (p: Record<string, string>) => {
    const s = new URLSearchParams({ m: ym(month), ...(q && { q }), ...(cat && { cat }), ...p });
    for (const [k, v] of [...s]) if (!v) s.delete(k);
    return `/charges?${s}`;
  };

  return (
    <div className="animate-rise">
      <PageHeader
        title="Charges"
        description="Toutes les dépenses hors achats de marchandises et hors salaires."
        actions={
          <>
            <div className="flex h-12 items-center overflow-hidden rounded-full bg-surface shadow-card">
              <Link href={href({ m: ym(prev) })} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Mois précédent"><ChevronLeft className="size-4" /></Link>
              <span className="min-w-[150px] text-center text-[16px] font-medium">{monthLabel(month)}</span>
              <Link href={href({ m: ym(next) })} className="grid h-full w-12 place-items-center text-[20px] text-accent-ink hover:bg-fill active:bg-fill" aria-label="Mois suivant"><ChevronRight className="size-4" /></Link>
            </div>
            <AddExpense categories={cats.map((c) => ({ id: c.id, name: c.name }))} defaultDate={isCurrent ? isoDate(today) : isoDate(month)} />
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          { label: "Total du mois", value: mad(total), sub: `${all.length} dépenses` },
          { label: "Charges fixes", value: mad(fixed), sub: total ? `${pct((fixed / total) * 100, 0)} du total` : "—" },
          { label: "Charges variables", value: mad(total - fixed), sub: total ? `${pct(((total - fixed) / total) * 100, 0)} du total` : "—" },
        ].map((k) => (
          <Card key={k.label} className="px-5 py-4">
            <div className="text-[14px] text-muted">{k.label}</div>
            <div className="num mt-1.5 text-[26px] font-semibold tracking-[-0.02em]">{k.value}</div>
            <div className="mt-0.5 text-[13px] text-faint">{k.sub}</div>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <form className="relative" action="/charges">
              <input type="hidden" name="m" value={ym(month)} />
              {cat && <input type="hidden" name="cat" value={cat} />}
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
              <input name="q" defaultValue={q} placeholder="Rechercher un libellé…" className="h-11 w-64 rounded-full border border-transparent bg-fill pl-9 pr-3 text-[16px] outline-none focus:border-accent focus:bg-surface" />
            </form>
            <div className="flex flex-wrap gap-1">
              <Link href={href({ cat: "" })} className={cn("h-11 rounded-full px-4 text-[16px] leading-[44px]", !cat ? "bg-accent-soft font-semibold text-accent-ink" : "text-ink-2 hover:bg-subtle")}>Toutes</Link>
              {byCat.slice(0, 6).map((c) => (
                <Link key={c.id} href={href({ cat: c.id })} className={cn("h-11 rounded-full px-4 text-[16px] leading-[44px]", cat === c.id ? "bg-accent-soft font-semibold text-accent-ink" : "text-ink-2 hover:bg-subtle")}>{c.name}</Link>
              ))}
            </div>
          </div>
          {rows.length === 0 ? (
            <Empty
              title={all.length === 0 ? "Aucune charge ce mois-ci" : "Aucun résultat"}
              text={all.length === 0 ? "Ajoutez le loyer, les factures et les petites dépenses pour suivre votre vrai résultat." : "Modifiez la recherche ou le filtre."}
              action={all.length > 0 ? <LinkButton href={href({ q: "", cat: "" })}>Effacer les filtres</LinkButton> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-line bg-subtle/50">
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Libellé</th>
                    <th className={cn(th, "hidden xl:table-cell")}>Catégorie</th>
                    <th className={cn(th, "text-right")}>Montant</th>
                    <th className={cn(th, "w-10")} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ e, catName }) => (
                    <tr key={e.id} className="group border-b border-line/70 last:border-0 hover:bg-subtle/40">
                      <td className={cn(td, "num whitespace-nowrap text-muted")}>{dateShort(e.expenseDate)}</td>
                      <td className={td}>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{e.label}</span>
                          {e.frequency !== "ONE_OFF" && <Badge tone="accent">{e.recurringExpenseId && <Repeat className="size-3" />}{FREQ[e.frequency]}</Badge>}
                        </div>
                        <div className="text-[13px] text-muted xl:hidden">{catName}</div>
                      </td>
                      <td className={cn(td, "hidden whitespace-nowrap text-ink-2 xl:table-cell")}>{catName}</td>
                      <td className={cn(td, "num whitespace-nowrap text-right font-medium")}>{mad(Number(e.amount), { decimals: true })}</td>
                      <td className={cn(td, "pr-3")}><span className="flex items-center justify-end"><EditExpense e={{ id: e.id, label: e.label, amount: String(Number(e.amount)), expenseDate: e.expenseDate, categoryId: e.categoryId, frequency: e.frequency, paymentMethod: e.paymentMethod, maintenanceItem: e.maintenanceItem }} categories={cats.map((c) => ({ id: c.id, name: c.name }))} /><DeleteExpense id={e.id} label={e.label} /></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Répartition" hint={monthLabel(month)} />
            {byCat.length === 0 ? (
              <Empty title="Rien à répartir" />
            ) : (
              <ul className="space-y-3 px-5 pb-5">
                {byCat.map((c) => (
                  <li key={c.id}>
                    <div className="flex justify-between text-[16px]">
                      <span>{c.name}</span>
                      <span className="num text-ink-2">{mad(c.total)}</span>
                    </div>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-subtle">
                      <div className={cn("h-full rounded-full", c.kind === "FIXED" ? "bg-ink-2/70" : "bg-accent")} style={{ width: `${(c.total / byCat[0].total) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Charges automatiques" hint="Ajoutées toutes seules chaque mois" action={<AddRecurring categories={cats.map((c) => ({ id: c.id, name: c.name }))} />} />
            {templates.length === 0 ? (
              <Empty title="Aucune charge automatique" text="Ajoutez le loyer ou un abonnement pour ne plus le saisir chaque mois." />
            ) : (
              <ul className="border-t border-line">
                {templates.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 border-b border-line/70 px-5 py-2.5 last:border-0">
                    <div className="min-w-0">
                      <div className="truncate text-[16px] font-medium">{t.label}</div>
                      <div className="num text-[13px] text-muted">{mad(Number(t.amount))} · le {t.dayOfMonth ?? 1} du mois</div>
                    </div>
                    <ActionButton action={stopRecurring.bind(null, t.id)} label="Arrêter" confirm="Arrêter ?" variant="ghost" />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <datalist id="maintenance-items">{maintItems.map((m) => <option key={m} value={m} />)}</datalist>
      <Card className="mt-5">
        <CardHeader title="Historique des maintenances" hint="Tous les mois · par équipement" />
        {maintGroups.length === 0 ? (
          <Empty title="Aucune maintenance enregistrée" text="Ajoutez une charge et remplissez « Équipement réparé ou entretenu »." />
        ) : (
          <ul className="border-t border-line">
            {maintGroups.map((g) => (
              <li key={g.name} className="border-b border-line/70 last:border-0">
                <details className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-2 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[16px] font-medium">{g.name}</div>
                      <div className="text-[13px] text-muted">{g.rows.length} intervention{g.rows.length > 1 ? "s" : ""} · dernière le {dateShort(g.rows[0].date)}</div>
                    </div>
                    <span className="num text-[16px] font-semibold">{mad(g.total, { decimals: true })}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-open:rotate-90" />
                  </summary>
                  <ul className="bg-subtle/50 px-5 py-2">
                    {g.rows.map((r) => (
                      <li key={r.id} className="flex justify-between gap-3 py-1.5 text-[15px]">
                        <span className="min-w-0"><span className="num text-muted">{dateShort(r.date)}</span> · {r.label}</span>
                        <span className="num shrink-0">{mad(Number(r.amount), { decimals: true })}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

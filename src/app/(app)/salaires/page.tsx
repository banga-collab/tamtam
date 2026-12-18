import { and, asc, eq, gte, isNull, lt } from "drizzle-orm";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Badge, Card, CardHeader, Empty, PageHeader, td, th } from "@/components/ui/primitives";
import { employees, employeeWorkdays, salaryAdvances, salaryPayments } from "@/db/schema";
import { computePayslip } from "@/domain/finance";
import { cn } from "@/lib/cn";
import { dateShort, isoDate, mad, monthLabel } from "@/lib/format";
import { getContext } from "@/server/context";
import { ActionButton } from "@/components/ui/panel-form";
import { ratesFrom } from "@/domain/payroll";
import { cancelSalary, deleteAdvance, endEmployee } from "./actions";
import { AddAdvance, AddEmployee, EditEmployee, PayButton } from "./salary-ui";

export const metadata = { title: "Salaires" };

const CONTRACT: Record<string, string> = { CDI: "CDI", CDD: "CDD", EXTRA: "Extra", STAGE: "Stage" };
const ym = (d: Date) => isoDate(d).slice(0, 7);

export default async function SalairesPage({ searchParams }: PageProps<"/salaires">) {
  const sp = await searchParams;
  const now = new Date();
  const month = typeof sp.m === "string" && /^\d{4}-\d{2}$/.test(sp.m)
    ? new Date(Number(sp.m.slice(0, 4)), Number(sp.m.slice(5)) - 1, 1)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const prev = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const from = isoDate(month);
  const to = isoDate(next);
  const { db, org } = await getContext("payroll");

  const rates = ratesFrom(org.settings);
  const staff = await db.select().from(employees).where(and(eq(employees.organizationId, org.id), eq(employees.isActive, true))).orderBy(asc(employees.fullName));
  const days = await db.select().from(employeeWorkdays).where(and(gte(employeeWorkdays.workDate, from), lt(employeeWorkdays.workDate, to)));
  const payments = await db.select().from(salaryPayments).where(and(eq(salaryPayments.organizationId, org.id), eq(salaryPayments.periodMonth, from)));
  const openAdv = await db.select().from(salaryAdvances).where(and(eq(salaryAdvances.organizationId, org.id), isNull(salaryAdvances.settledInPaymentId), lt(salaryAdvances.advanceDate, to)));
  const monthAdv = await db.select().from(salaryAdvances).where(and(eq(salaryAdvances.organizationId, org.id), gte(salaryAdvances.advanceDate, from), lt(salaryAdvances.advanceDate, to)));

  const rows = staff
    .filter((e) => e.hireDate < to)
    .map((e) => {
      const paid = payments.find((p) => p.employeeId === e.id && p.status === "PAID");
      const worked = days.filter((d) => d.employeeId === e.id).length;
      const adv = openAdv.filter((a) => a.employeeId === e.id).reduce((s, a) => s + Number(a.amount), 0);
      const slip = paid
        ? { baseAmount: Number(paid.baseAmount), advancesDeducted: Number(paid.advancesDeducted), netPaid: Number(paid.netPaid) }
        : computePayslip({ payType: e.payType, baseSalary: Number(e.baseSalary), daysWorked: worked, openAdvances: adv, declared: e.isDeclared ? { dependents: e.dependents, rates } : undefined });
      const legal = paid ? Number(paid.cnss) + Number(paid.amo) + Number(paid.incomeTax) : "cnss" in slip ? slip.cnss + slip.amo + slip.incomeTax : 0;
      return { e, paid, worked, slip, legal };
    });

  const gross = rows.reduce((s, r) => s + r.slip.baseAmount, 0);
  const paidTotal = rows.filter((r) => r.paid).reduce((s, r) => s + r.slip.netPaid, 0);
  const toPay = rows.filter((r) => !r.paid).reduce((s, r) => s + r.slip.netPaid, 0);
  const advTotal = openAdv.reduce((s, a) => s + Number(a.amount), 0);
  const isCurrent = ym(month) === ym(now);
  const today = isoDate(now);
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.fullName ?? "—";

  return (
    <div className="animate-rise">
      <PageHeader
        title="Salaires"
        description="Masse salariale, avances et paiements du personnel."
        actions={
          <>
            <div className="flex h-11 items-center rounded-lg border border-line bg-surface">
              <Link href={`/salaires?m=${ym(prev)}`} className="grid h-full w-11 place-items-center text-muted hover:text-ink" aria-label="Mois précédent"><ChevronLeft className="size-4" /></Link>
              <span className="min-w-[150px] text-center text-[15px] font-medium">{monthLabel(month)}</span>
              <Link href={`/salaires?m=${ym(next)}`} className="grid h-full w-11 place-items-center text-muted hover:text-ink" aria-label="Mois suivant"><ChevronRight className="size-4" /></Link>
            </div>
            <AddEmployee today={today} />
            <AddAdvance staff={staff.map((s) => ({ id: s.id, name: s.fullName }))} today={today} />
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          { label: "Salaires du mois", value: mad(gross), sub: `${rows.length} personnes` },
          { label: "Reste à payer", value: mad(toPay), sub: isCurrent ? "net, avances déduites" : "net estimé", tone: toPay > 0 ? "warn" : undefined },
          { label: "Avances en cours", value: mad(advTotal), sub: `${openAdv.length} non encore déduites` },
        ].map((k) => (
          <Card key={k.label} className="px-5 py-4">
            <div className="text-[13.5px] text-muted">{k.label}</div>
            <div className={cn("num mt-1.5 whitespace-nowrap text-[26px] font-semibold tracking-[-0.02em]", k.tone === "warn" && "text-warn", k.tone === "ok" && "text-ok")}>{k.value}</div>
            <div className="mt-0.5 text-[13px] text-faint">{k.sub}</div>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden">
          {rows.length === 0 ? (
            <Empty title="Aucun employé" text="Ajoutez votre équipe pour calculer la masse salariale et le résultat réel." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px]">
                <thead className="border-b border-line bg-subtle/50">
                  <tr>
                    <th className={th}>Employé</th>
                    <th className={cn(th, "text-right")}>Avances</th>
                    <th className={cn(th, "text-right")}>À payer</th>
                    <th className={cn(th, "text-right")} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ e, paid, worked, slip, legal }) => (
                    <tr key={e.id} className="border-b border-line/70 last:border-0 hover:bg-subtle/40">
                      <td className={cn(td, "py-3")}>
                        <div className="flex items-center gap-2 font-[family-name:var(--font-display)] font-medium">
                          {e.fullName}
                          {e.contractType !== "CDI" && <Badge>{CONTRACT[e.contractType]}</Badge>}
                          {e.isDeclared && <Badge tone="accent">CNSS</Badge>}
                        </div>
                        <div className="text-[13.5px] text-muted">
                          {e.position} · {e.payType === "DAILY" ? `${mad(Number(e.baseSalary))} par jour × ${worked} jours` : `${mad(Number(e.baseSalary))} par mois`}
                          {legal > 0 && ` · CNSS, AMO, IR : −${mad(legal)}`}
                        </div>
                        <div className="-ml-3 mt-0.5 flex">
                          <EditEmployee e={{ id: e.id, fullName: e.fullName, position: e.position, phone: e.phone ?? "", contractType: e.contractType, payType: e.payType, baseSalary: String(Number(e.baseSalary)), hireDate: e.hireDate, isDeclared: e.isDeclared, dependents: String(e.dependents) }} />
                          <ActionButton action={endEmployee.bind(null, e.id)} label="A quitté" confirm="Retirer du personnel ?" variant="ghost" />
                        </div>
                      </td>
                      <td className={cn(td, "num whitespace-nowrap text-right", slip.advancesDeducted > 0 ? "text-warn" : "text-faint")}>
                        {slip.advancesDeducted > 0 ? `−${mad(slip.advancesDeducted)}` : "—"}
                      </td>
                      <td className={cn(td, "num whitespace-nowrap text-right font-semibold")}>{mad(slip.netPaid)}</td>
                      <td className={cn(td, "text-right")}>
                        {paid ? (
                          <span className="inline-flex flex-col items-end gap-1"><Badge tone="ok">Payé le {dateShort(paid.paidAt!)}</Badge><ActionButton action={cancelSalary.bind(null, paid.id)} label="Annuler le paiement" confirm="Annuler ?" variant="ghost" /></span>
                        ) : (
                          <PayButton employeeId={e.id} name={e.fullName} month={ym(month)} monthName={monthLabel(month)} daily={e.payType === "DAILY"} days={worked} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Avances du mois" hint={monthLabel(month)} />
          {monthAdv.length === 0 ? (
            <Empty title="Aucune avance" text="Les avances données apparaissent ici puis sont déduites du salaire." />
          ) : (
            <ul className="border-t border-line">
              {monthAdv.map((a) => (
                <li key={a.id} className="flex items-center justify-between border-b border-line/70 px-5 py-2.5 last:border-0">
                  <div>
                    <div className="text-[15px] font-medium">{nameOf(a.employeeId)}</div>
                    <div className="text-[13px] text-muted">{dateShort(a.advanceDate)}{a.notes ? ` · ${a.notes}` : ""}</div>
                  </div>
                  <div className="text-right">
                    <div className="num text-[15px]">{mad(Number(a.amount))}</div>
                    <div className="text-[12.5px]">{a.settledInPaymentId ? <span className="text-ok">déduite</span> : <span className="text-warn">en cours</span>}</div>
                  </div>
                  {!a.settledInPaymentId && <ActionButton action={deleteAdvance.bind(null, a.id)} label="Supprimer" confirm="Supprimer ?" variant="ghost" />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="mt-6 text-[13px] text-faint">
        Montants bruts saisis. Le calcul CNSS / AMO / IR sera ajouté avec le module de paie complet.
      </p>
    </div>
  );
}

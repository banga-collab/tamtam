"use server";

import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, employees, employeeWorkdays, salaryAdvances, salaryPayments } from "@/db/schema";
import { computePayslip } from "@/domain/finance";
import { ratesFrom } from "@/domain/payroll";
import { isoDate } from "@/lib/format";
import { getContext } from "@/server/context";
import { data, invalid, type FormState } from "@/server/form";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide");
const refresh = () => {
  revalidatePath("/salaires");
  revalidatePath("/");
  revalidatePath("/rapports");
};

const EmployeeSchema = z.object({
  fullName: z.string().trim().min(3, "Nom complet requis"),
  position: z.string().trim().min(2, "Poste requis"),
  phone: z.string().trim().max(30).optional(),
  contractType: z.enum(["CDI", "CDD", "EXTRA", "STAGE"]),
  payType: z.enum(["MONTHLY", "DAILY"]),
  baseSalary: z.coerce.number({ message: "Montant invalide" }).positive("Montant positif requis").max(200_000),
  hireDate: dateStr,
  isDeclared: z.string().optional(),
  dependents: z.coerce.number({ message: "Nombre invalide" }).int("Nombre entier").min(0).max(20).default(0),
});

function employeeValues(d: z.infer<typeof EmployeeSchema>) {
  return {
    fullName: d.fullName, position: d.position, phone: d.phone || null, contractType: d.contractType, payType: d.payType,
    baseSalary: String(d.baseSalary), hireDate: d.hireDate, isDeclared: !!d.isDeclared, dependents: d.dependents,
  };
}

export async function createEmployee(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("payroll");
  const p = EmployeeSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const [e] = await db.insert(employees).values({ ...employeeValues(p.data), organizationId: org.id, restaurantId: resto.id }).returning();
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "employee.create", entityType: "employee", entityId: e.id, data: p.data });
  refresh();
  return { ok: true, message: `${p.data.fullName} ajouté(e) au personnel.` };
}

export async function updateEmployee(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("payroll");
  const id = String(form.get("employeeId") ?? "");
  const p = EmployeeSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const [e] = await db.update(employees).set({ ...employeeValues(p.data), updatedAt: new Date() })
    .where(and(eq(employees.id, id), eq(employees.organizationId, org.id))).returning();
  if (!e) return { ok: false, message: "Employé introuvable." };
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "employee.update", entityType: "employee", entityId: e.id, data: p.data });
  refresh();
  return { ok: true, message: `Fiche de ${e.fullName} modifiée.` };
}

/** L'employé a quitté : il sort de la liste, ses paiements passés restent. */
export async function endEmployee(id: string): Promise<FormState> {
  const { db, org, user } = await getContext("payroll");
  const [e] = await db.update(employees).set({ isActive: false, endDate: isoDate(new Date()), updatedAt: new Date() })
    .where(and(eq(employees.id, id), eq(employees.organizationId, org.id))).returning();
  if (!e) return { ok: false, message: "Employé introuvable." };
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "employee.end", entityType: "employee", entityId: e.id, data: { name: e.fullName } });
  refresh();
  return { ok: true, message: `${e.fullName} ne fait plus partie du personnel.` };
}

const AdvanceSchema = z.object({
  employeeId: z.string({ message: "Choisissez un employé" }).uuid("Choisissez un employé"),
  amount: z.coerce.number({ message: "Montant invalide" }).positive("Montant positif requis").max(100_000),
  advanceDate: dateStr,
  paymentMethod: z.enum(["CASH", "CARD", "TRANSFER", "CHEQUE"]),
  notes: z.string().trim().max(300).optional(),
});

export async function createAdvance(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("payroll");
  const p = AdvanceSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const [emp] = await db.select().from(employees).where(and(eq(employees.id, p.data.employeeId), eq(employees.organizationId, org.id)));
  if (!emp) return { ok: false, message: "Employé introuvable." };
  const [a] = await db.insert(salaryAdvances).values({ ...p.data, notes: p.data.notes || null, amount: String(p.data.amount), organizationId: org.id }).returning();
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "salary_advance.create", entityType: "salary_advance", entityId: a.id, data: p.data });
  refresh();
  return { ok: true, message: `Avance de ${p.data.amount} MAD enregistrée pour ${emp.fullName}.` };
}

/** Supprimer une avance saisie par erreur (seulement si elle n'a pas encore été retenue). */
export async function deleteAdvance(id: string): Promise<FormState> {
  const { db, org, user } = await getContext("payroll");
  const [a] = await db.select().from(salaryAdvances).where(and(eq(salaryAdvances.id, id), eq(salaryAdvances.organizationId, org.id)));
  if (!a) return { ok: false, message: "Avance introuvable." };
  if (a.settledInPaymentId) return { ok: false, message: "Cette avance a déjà été retenue sur un salaire." };
  await db.delete(salaryAdvances).where(eq(salaryAdvances.id, id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "salary_advance.delete", entityType: "salary_advance", entityId: id, data: a });
  refresh();
  return { ok: true, message: "Avance supprimée." };
}

const PaySchema = z.object({
  employeeId: z.string().uuid(),
  month: z.string().regex(/^\d{4}-\d{2}$/, "Mois invalide"),
  bonuses: z.coerce.number({ message: "Montant invalide" }).min(0, "Montant invalide").max(1_000_000).default(0),
  deductions: z.coerce.number({ message: "Montant invalide" }).min(0, "Montant invalide").max(1_000_000).default(0),
  daysWorked: z.coerce.number({ message: "Nombre invalide" }).min(0).max(31).optional(),
  paymentMethod: z.enum(["CASH", "TRANSFER", "CHEQUE"]),
});

/** Pay one employee for a month: the payslip is computed on the server and open advances are settled. */
export async function paySalary(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("payroll");
  const raw = data(form);
  if (raw.bonuses === "") delete raw.bonuses;
  if (raw.deductions === "") delete raw.deductions;
  if (raw.daysWorked === "" || raw.daysWorked === undefined) delete raw.daysWorked;
  const p = PaySchema.safeParse(raw);
  if (!p.success) return invalid(form, p.error.issues);
  const d = p.data;
  const period = `${d.month}-01`;
  const [y, m] = d.month.split("-").map(Number);
  const nextMonth = isoDate(new Date(y, m, 1));

  return db.transaction(async (tx) => {
    const [emp] = await tx.select().from(employees).where(and(eq(employees.id, d.employeeId), eq(employees.organizationId, org.id)));
    if (!emp) return { ok: false, message: "Employé introuvable." };
    const [existing] = await tx.select().from(salaryPayments).where(and(eq(salaryPayments.employeeId, emp.id), eq(salaryPayments.periodMonth, period)));
    if (existing?.status === "PAID") return { ok: false, message: "Ce salaire est déjà payé." };
    const [{ days }] = await tx.select({ days: sql<number>`count(*)::int` }).from(employeeWorkdays)
      .where(and(eq(employeeWorkdays.employeeId, emp.id), gte(employeeWorkdays.workDate, period), lt(employeeWorkdays.workDate, nextMonth)));
    const open = await tx.select().from(salaryAdvances)
      .where(and(eq(salaryAdvances.employeeId, emp.id), isNull(salaryAdvances.settledInPaymentId), lt(salaryAdvances.advanceDate, nextMonth)));
    const slip = computePayslip({
      payType: emp.payType, baseSalary: Number(emp.baseSalary), daysWorked: d.daysWorked ?? days, bonuses: d.bonuses, deductions: d.deductions,
      openAdvances: open.reduce((a, x) => a + Number(x.amount), 0),
      declared: emp.isDeclared ? { dependents: emp.dependents, rates: ratesFrom(org.settings) } : undefined,
    });
    const values = {
      organizationId: org.id, employeeId: emp.id, periodMonth: period, baseAmount: String(slip.baseAmount), bonuses: String(slip.bonuses),
      deductions: String(slip.deductions), advancesDeducted: String(slip.advancesDeducted), cnss: String(slip.cnss), amo: String(slip.amo),
      incomeTax: String(slip.incomeTax), employerCost: String(slip.employerCost), netPaid: String(slip.netPaid),
      status: "PAID" as const, paidAt: isoDate(new Date()), paymentMethod: d.paymentMethod,
    };
    const [pay] = existing
      ? await tx.update(salaryPayments).set(values).where(eq(salaryPayments.id, existing.id)).returning()
      : await tx.insert(salaryPayments).values(values).returning();
    // Settle advances oldest first, up to what was deducted.
    let left = slip.advancesDeducted;
    for (const a of open.sort((x, z) => x.advanceDate.localeCompare(z.advanceDate))) {
      if (left + 1e-9 < Number(a.amount)) break;
      left -= Number(a.amount);
      await tx.update(salaryAdvances).set({ settledInPaymentId: pay.id }).where(eq(salaryAdvances.id, a.id));
    }
    await tx.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "salary.pay", entityType: "salary_payment", entityId: pay.id, data: { ...slip, month: d.month } });
    refresh();
    return { ok: true, message: `Salaire de ${emp.fullName} payé : ${slip.netPaid.toLocaleString("fr-FR")} MAD.` };
  });
}

/** Annuler un paiement saisi par erreur : le salaire redevient « à payer » et les avances retenues sont rouvertes. */
export async function cancelSalary(paymentId: string): Promise<FormState> {
  const { db, org, user } = await getContext("payroll");
  const [pay] = await db.select().from(salaryPayments).where(and(eq(salaryPayments.id, paymentId), eq(salaryPayments.organizationId, org.id)));
  if (!pay) return { ok: false, message: "Paiement introuvable." };
  await db.transaction(async (tx) => {
    await tx.update(salaryAdvances).set({ settledInPaymentId: null }).where(eq(salaryAdvances.settledInPaymentId, pay.id));
    await tx.delete(salaryPayments).where(eq(salaryPayments.id, pay.id));
    await tx.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "salary.cancel", entityType: "salary_payment", entityId: pay.id, data: pay });
  });
  refresh();
  return { ok: true, message: "Paiement annulé." };
}

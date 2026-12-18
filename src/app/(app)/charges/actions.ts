"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, expenseCategories, expenses, recurringExpenses } from "@/db/schema";
import { getContext } from "@/server/context";
import { formObject } from "@/lib/forms";

export type FormState = { ok: boolean; message: string; errors?: Record<string, string>; values?: Record<string, string> } | null;

const ExpenseSchema = z.object({
  label: z.string().trim().min(2, "Indiquez un libellé"),
  categoryId: z.string({ message: "Choisissez une catégorie" }).uuid("Choisissez une catégorie"),
  amount: z.coerce.number({ message: "Montant invalide" }).positive("Le montant doit être positif").max(10_000_000, "Montant trop élevé"),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide"),
  frequency: z.enum(["ONE_OFF", "DAILY", "MONTHLY"]),
  paymentMethod: z.enum(["CASH", "CARD", "TRANSFER", "CHEQUE"]),
  notes: z.string().trim().max(500).optional(),
  maintenanceItem: z.string().trim().max(60, "60 caractères au plus").optional(),
});

export async function createExpense(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("finance");
  const parsed = ExpenseSchema.safeParse(formObject(form));
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return { ok: false, message: "Vérifiez les champs signalés.", errors, values: Object.fromEntries([...form].map(([k, v]) => [k, String(v)])) };
  }
  const d = parsed.data;
  // The category must belong to this organization.
  const [cat] = await db.select().from(expenseCategories).where(and(eq(expenseCategories.id, d.categoryId), eq(expenseCategories.organizationId, org.id)));
  if (!cat) return { ok: false, message: "Catégorie inconnue." };

  const [row] = await db.insert(expenses).values({
    organizationId: org.id, restaurantId: resto.id, categoryId: d.categoryId, label: d.label, amount: String(d.amount),
    expenseDate: d.expenseDate, frequency: d.frequency, paymentMethod: d.paymentMethod, notes: d.notes || null, maintenanceItem: d.maintenanceItem || null, createdBy: user.id,
  }).returning();
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "expense.create", entityType: "expense", entityId: row.id, data: d });
  revalidatePath("/charges");
  revalidatePath("/");
  return { ok: true, message: `Charge « ${d.label} » enregistrée.` };
}

export async function deleteExpense(id: string): Promise<FormState> {
  const { db, org, user } = await getContext("finance");
  const [row] = await db.select().from(expenses).where(and(eq(expenses.id, id), eq(expenses.organizationId, org.id)));
  if (!row) return { ok: false, message: "Charge introuvable." };
  await db.delete(expenses).where(eq(expenses.id, id));
  // Audit keeps a full copy of what was deleted.
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "expense.delete", entityType: "expense", entityId: id, data: row });
  revalidatePath("/charges");
  revalidatePath("/");
  return { ok: true, message: "Charge supprimée." };
}

export async function updateExpense(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("finance");
  const id = String(form.get("expenseId") ?? "");
  const parsed = ExpenseSchema.safeParse(formObject(form));
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return { ok: false, message: "Vérifiez les champs signalés.", errors, values: Object.fromEntries([...form].map(([k, v]) => [k, String(v)])) };
  }
  const d = parsed.data;
  const [cat] = await db.select().from(expenseCategories).where(and(eq(expenseCategories.id, d.categoryId), eq(expenseCategories.organizationId, org.id)));
  if (!cat) return { ok: false, message: "Catégorie inconnue." };
  const [before] = await db.select().from(expenses).where(and(eq(expenses.id, id), eq(expenses.organizationId, org.id)));
  if (!before) return { ok: false, message: "Charge introuvable." };
  await db.update(expenses).set({
    categoryId: d.categoryId, label: d.label, amount: String(d.amount), expenseDate: d.expenseDate, frequency: d.frequency,
    paymentMethod: d.paymentMethod, maintenanceItem: d.maintenanceItem || null, updatedAt: new Date(),
  }).where(eq(expenses.id, id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "expense.update", entityType: "expense", entityId: id, data: { before, after: d } });
  revalidatePath("/charges");
  revalidatePath("/");
  return { ok: true, message: "Charge modifiée." };
}

/* ── Charges automatiques chaque mois ── */
const RecurringSchema = z.object({
  label: z.string().trim().min(2, "Indiquez un libellé"),
  categoryId: z.string({ message: "Choisissez une catégorie" }).uuid("Choisissez une catégorie"),
  amount: z.coerce.number({ message: "Montant invalide" }).positive("Le montant doit être positif").max(10_000_000),
  dayOfMonth: z.coerce.number({ message: "Jour invalide" }).int("Jour invalide").min(1, "Entre 1 et 31").max(31, "Entre 1 et 31"),
});

export async function createRecurring(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("finance");
  const p = RecurringSchema.safeParse(formObject(form));
  if (!p.success) {
    const errors: Record<string, string> = {};
    for (const i of p.error.issues) errors[String(i.path[0])] ??= i.message;
    return { ok: false, message: "Vérifiez les champs signalés.", errors, values: Object.fromEntries([...form].map(([k, v]) => [k, String(v)])) };
  }
  const [cat] = await db.select().from(expenseCategories).where(and(eq(expenseCategories.id, p.data.categoryId), eq(expenseCategories.organizationId, org.id)));
  if (!cat) return { ok: false, message: "Catégorie inconnue." };
  const today = new Date();
  const [r] = await db.insert(recurringExpenses).values({
    organizationId: org.id, restaurantId: resto.id, categoryId: cat.id, label: p.data.label, amount: String(p.data.amount), frequency: "MONTHLY",
    dayOfMonth: p.data.dayOfMonth, startDate: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`,
  }).returning();
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "recurring.create", entityType: "recurring_expense", entityId: r.id, data: p.data });
  revalidatePath("/charges");
  return { ok: true, message: `« ${p.data.label} » sera ajoutée chaque mois, le ${p.data.dayOfMonth}.` };
}

/** Arrêter une charge automatique. Les charges déjà créées restent. */
export async function stopRecurring(id: string): Promise<FormState> {
  const { db, org, user } = await getContext("finance");
  const [r] = await db.update(recurringExpenses).set({ isActive: false, updatedAt: new Date() })
    .where(and(eq(recurringExpenses.id, id), eq(recurringExpenses.organizationId, org.id))).returning();
  if (!r) return { ok: false, message: "Charge automatique introuvable." };
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "recurring.stop", entityType: "recurring_expense", entityId: id, data: { label: r.label } });
  revalidatePath("/charges");
  return { ok: true, message: `« ${r.label} » ne sera plus ajoutée.` };
}

import "server-only";
import { and, eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { expenses, recurringExpenses } from "@/db/schema";
import { isoDate } from "@/lib/format";

/**
 * Create this month's charges from the monthly templates (loyer, abonnements…).
 * Safe to call on every page load: a template produces at most one charge per
 * date (unique index), and only once its day of the month has arrived.
 */
export async function generateRecurringExpenses(db: Database, orgId: string, now = new Date()): Promise<number> {
  const templates = await db.select().from(recurringExpenses)
    .where(and(eq(recurringExpenses.organizationId, orgId), eq(recurringExpenses.isActive, true), eq(recurringExpenses.frequency, "MONTHLY")));
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let created = 0;
  for (const t of templates) {
    const day = Math.min(t.dayOfMonth ?? 1, lastDay);
    if (day > now.getDate()) continue;
    const date = isoDate(new Date(now.getFullYear(), now.getMonth(), day));
    if (date < t.startDate || (t.endDate && date > t.endDate)) continue;
    const r = await db.insert(expenses).values({
      organizationId: orgId, restaurantId: t.restaurantId, categoryId: t.categoryId, label: t.label, amount: t.amount,
      expenseDate: date, frequency: "MONTHLY", paymentMethod: "TRANSFER", recurringExpenseId: t.id,
    }).onConflictDoNothing().returning({ id: expenses.id });
    created += r.length;
  }
  return created;
}

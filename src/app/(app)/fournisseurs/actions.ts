"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, suppliers } from "@/db/schema";
import { getContext } from "@/server/context";
import { data, invalid, type FormState } from "@/server/form";

const Schema = z.object({
  name: z.string().trim().min(2, "Nom du fournisseur requis"),
  contactName: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().email("E-mail invalide").optional().or(z.literal("")),
  paymentTerms: z.string().trim().max(80).optional(),
  leadTimeDays: z.coerce.number({ message: "Nombre invalide" }).int("Nombre entier").min(0).max(60).default(2),
  notes: z.string().trim().max(300).optional(),
});

const clean = (d: z.infer<typeof Schema>) => ({
  name: d.name, contactName: d.contactName || null, phone: d.phone || null, email: d.email || null,
  paymentTerms: d.paymentTerms || null, leadTimeDays: d.leadTimeDays, notes: d.notes || null,
});

export async function saveSupplier(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("purchases");
  const p = Schema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const id = String(form.get("supplierId") ?? "");
  if (id) {
    const [row] = await db.update(suppliers).set({ ...clean(p.data), updatedAt: new Date() }).where(and(eq(suppliers.id, id), eq(suppliers.organizationId, org.id))).returning();
    if (!row) return { ok: false, message: "Fournisseur introuvable." };
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "supplier.update", entityType: "supplier", entityId: id, data: p.data });
  } else {
    const [row] = await db.insert(suppliers).values({ ...clean(p.data), organizationId: org.id }).returning();
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "supplier.create", entityType: "supplier", entityId: row.id, data: p.data });
  }
  revalidatePath("/fournisseurs");
  revalidatePath("/commandes");
  return { ok: true, message: id ? "Fournisseur modifié." : `« ${p.data.name} » ajouté.` };
}

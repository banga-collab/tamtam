"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auditLogs, categories, expenseCategories, locations, organizations, restaurants } from "@/db/schema";
import { StockError } from "@/domain/stock";
import { removePlace } from "@/domain/stock-places";
import { clearBusinessData } from "@/domain/operations";
import { DEFAULT_RATES, type PayrollRates } from "@/domain/payroll";
import { getContext } from "@/server/context";
import { data, invalid, refused, type FormState } from "@/server/form";

const refreshAll = () => revalidatePath("/", "layout");

const IdentitySchema = z.object({
  productName: z.string().trim().min(2, "Nom requis").max(40),
  restaurantName: z.string().trim().min(2, "Nom requis").max(80),
});

export async function saveIdentity(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("settings");
  const p = IdentitySchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  await db.update(organizations).set({ productName: p.data.productName, name: p.data.restaurantName, updatedAt: new Date() }).where(eq(organizations.id, org.id));
  await db.update(restaurants).set({ name: p.data.restaurantName, updatedAt: new Date() }).where(eq(restaurants.id, resto.id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "settings.identity", entityType: "organization", entityId: org.id, data: p.data });
  refreshAll();
  return { ok: true, message: "Enregistré." };
}

const slug = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);
const NameSchema = z.object({ name: z.string().trim().min(2, "Nom requis").max(60), kind: z.enum(["location", "category", "expense"]) });

/** Ajouter un lieu de stockage, une famille de produits ou une catégorie de charges. */
export async function addListItem(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("settings");
  const p = NameSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const { name, kind } = p.data;
  const key = `${slug(name)}_${Date.now().toString(36).slice(-4).toUpperCase()}`;
  if (kind === "location") {
    await db.insert(locations).values({ organizationId: org.id, restaurantId: resto.id, name });
  } else if (kind === "category") {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(categories).where(eq(categories.organizationId, org.id));
    await db.insert(categories).values({ organizationId: org.id, key, name, sortOrder: n });
  } else {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(expenseCategories).where(eq(expenseCategories.organizationId, org.id));
    await db.insert(expenseCategories).values({ organizationId: org.id, key, name, sortOrder: n });
  }
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: `settings.add_${kind}`, entityType: kind, data: { name } });
  refreshAll();
  return { ok: true, message: `« ${name} » ajouté.` };
}

export async function renameListItem(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("settings");
  const p = NameSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const id = String(form.get("id") ?? "");
  const { name, kind } = p.data;
  const table = kind === "location" ? locations : kind === "category" ? categories : expenseCategories;
  const r = await db.update(table).set({ name, updatedAt: new Date() }).where(and(eq(table.id, id), eq(table.organizationId, org.id))).returning({ id: table.id });
  if (r.length === 0) return refused(form, "Élément introuvable.");
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: `settings.rename_${kind}`, entityType: kind, entityId: id, data: { name } });
  refreshAll();
  return { ok: true, message: "Renommé." };
}

/** Retirer un lieu de stockage vide. Son historique reste. */
export async function removeLocation(id: string): Promise<FormState> {
  const { db, org, user } = await getContext("settings");
  try {
    const place = await removePlace(db, org.id, id);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "settings.remove_location", entityType: "location", entityId: id, data: { name: place.name } });
    refreshAll();
    return { ok: true, message: `« ${place.name} » retiré.` };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

const rate = (max: number) => z.coerce.number({ message: "Nombre invalide" }).min(0, "Nombre invalide").max(max, "Valeur trop élevée");
const RatesSchema = z.object({ cnssEmployee: rate(100), cnssCeiling: rate(1_000_000), amoEmployee: rate(100), cnssEmployer: rate(100), employerUncapped: rate(100) });

export async function savePayrollRates(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("settings");
  const raw: Record<string, string> = {};
  for (const k of Object.keys(DEFAULT_RATES)) raw[k] = String(form.get(k) ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", ".");
  const p = RatesSchema.safeParse(raw);
  if (!p.success) return invalid(form, p.error.issues);
  const payroll: PayrollRates = p.data;
  await db.update(organizations).set({ settings: { ...(org.settings ?? {}), payroll }, updatedAt: new Date() }).where(eq(organizations.id, org.id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "settings.payroll_rates", entityType: "organization", entityId: org.id, data: payroll });
  revalidatePath("/salaires");
  revalidatePath("/parametres");
  return { ok: true, message: "Taux enregistrés. Ils s'appliquent aux prochains paiements." };
}

/**
 * Commencer avec ses vraies données : efface toute l'activité (démo comprise).
 * Only someone with full access can do it, and only after typing the word.
 */
export async function startWithRealData(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user, permissions } = await getContext("settings");
  if (!permissions.includes("*")) return refused(null, "Seul le propriétaire peut faire cela.");
  if (String(form.get("confirm") ?? "").trim().toUpperCase() !== "EFFACER") return refused(null, "Tapez le mot EFFACER pour confirmer.");
  await clearBusinessData(db, org.id, user.id);
  refreshAll();
  redirect("/parametres?pret=1");
}

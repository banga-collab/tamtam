"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs } from "@/db/schema";
import { StockError } from "@/domain/stock";
import { cancelProduction, keepPreparationInStock, produce } from "@/domain/stock-plus";
import { getContext } from "@/server/context";
import { data, invalid, refused, type FormState } from "@/server/form";

const refresh = () => { for (const p of ["/preparations", "/produits", "/mouvements", "/a-utiliser", "/recettes", "/"]) revalidatePath(p); };
const UNITS = { kg: ["g", 1000], L: ["ml", 1000], pc: ["pc", 1] } as const;

const KeepSchema = z.object({
  recipeId: z.string().uuid(),
  unit: z.enum(["kg", "L", "pc"], { message: "Choisissez une unité" }),
  quantity: z.coerce.number({ message: "Nombre invalide" }).positive("Indiquez combien une recette donne"),
  shelfLifeDays: z.union([z.literal(""), z.coerce.number().int().min(1).max(365)]).optional(),
});

export async function keepInStock(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const p = KeepSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const [unit, factor] = UNITS[p.data.unit];
  try {
    await keepPreparationInStock(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id },
      { recipeId: p.data.recipeId, unit, batchQuantity: p.data.quantity * factor, shelfLifeDays: p.data.shelfLifeDays ? Number(p.data.shelfLifeDays) : undefined });
  } catch (e) {
    if (e instanceof StockError) return refused(form, e.message);
    throw e;
  }
  refresh();
  return { ok: true, message: "Cette préparation est maintenant suivie en stock." };
}

const MakeSchema = z.object({
  recipeId: z.string().uuid(),
  factor: z.coerce.number().positive(),
  quantity: z.coerce.number({ message: "Nombre invalide" }).positive("Indiquez la quantité préparée"),
});

export async function makePreparation(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const p = MakeSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  try {
    const r = await produce(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, { recipeId: p.data.recipeId, quantity: p.data.quantity * p.data.factor });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "production.make", entityType: "recipe", entityId: p.data.recipeId, data: { quantity: p.data.quantity, cost: r.cost } });
  } catch (e) {
    if (e instanceof StockError) return refused(form, e.message);
    throw e;
  }
  refresh();
  return { ok: true, message: "Préparation enregistrée. Les ingrédients sont sortis du stock." };
}

export async function undoPreparation(batchId: string): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  try {
    await cancelProduction(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, batchId);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "production.cancel", entityType: "production", entityId: batchId });
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
  refresh();
  return { ok: true, message: "Préparation annulée. Les ingrédients sont revenus en stock." };
}

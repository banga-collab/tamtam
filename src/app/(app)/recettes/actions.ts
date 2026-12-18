"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, menuItemPhotos, menuItems, products, recipeItems, recipes, recipeVersions } from "@/db/schema";
import { loadBook } from "@/domain/operations";
import { expandRecipe, RecipeError } from "@/domain/recipes";
import { getContext } from "@/server/context";
import { data, invalid, refused, type FormState } from "@/server/form";

const refresh = (id?: string) => {
  revalidatePath("/recettes");
  revalidatePath("/ventes");
  revalidatePath("/rapports");
  if (id) revalidatePath(`/recettes/${id}`);
};

const ItemSchema = z.object({
  name: z.string().trim().min(2, "Donnez un nom"),
  menuCategory: z.string().trim().min(2, "Indiquez une famille (Boissons, Plats…)"),
  sellingPrice: z.coerce.number({ message: "Prix invalide" }).min(0, "Prix invalide").max(100_000),
  kind: z.enum(["DISH", "SUB"]).default("DISH"),
  description: z.string().trim().max(200, "200 caractères au plus").optional(),
});

/** Nouveau plat (vendu) ou nouvelle préparation (pâte, sauce… utilisée dans d'autres recettes). */
export async function createRecipe(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("recipes");
  const raw = data(form);
  if (raw.kind === "SUB") { raw.menuCategory ||= "Préparation"; raw.sellingPrice ||= "0"; }
  const p = ItemSchema.safeParse(raw);
  if (!p.success) return invalid(form, p.error.issues);
  const d = p.data;
  const id = await db.transaction(async (tx) => {
    let menuItemId: string | null = null;
    if (d.kind === "DISH") {
      const [mi] = await tx.insert(menuItems).values({ organizationId: org.id, name: d.name, menuCategory: d.menuCategory, sellingPrice: String(d.sellingPrice) }).returning();
      menuItemId = mi.id;
    }
    const [r] = await tx.insert(recipes).values({ organizationId: org.id, name: d.name, menuItemId, isSubRecipe: d.kind === "SUB" }).returning();
    const [v] = await tx.insert(recipeVersions).values({ recipeId: r.id, version: 1 }).returning();
    await tx.update(recipes).set({ currentVersionId: v.id }).where(eq(recipes.id, r.id));
    await tx.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "recipe.create", entityType: "recipe", entityId: r.id, data: d });
    return r.id;
  });
  refresh(id);
  return { ok: true, message: `« ${d.name} » créé. Ouvrez-le pour ajouter ses ingrédients.` };
}

export async function updateMenuItem(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("recipes");
  const recipeId = String(form.get("recipeId") ?? "");
  const p = ItemSchema.safeParse(data(form));
  if (!p.success) return invalid(form, p.error.issues);
  const [r] = await db.select().from(recipes).where(and(eq(recipes.id, recipeId), eq(recipes.organizationId, org.id)));
  if (!r) return refused(form, "Recette introuvable.");
  await db.update(recipes).set({ name: p.data.name, updatedAt: new Date() }).where(eq(recipes.id, r.id));
  if (r.menuItemId) {
    await db.update(menuItems).set({ name: p.data.name, menuCategory: p.data.menuCategory, sellingPrice: String(p.data.sellingPrice), description: p.data.description || null, updatedAt: new Date() }).where(eq(menuItems.id, r.menuItemId));
  }
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "recipe.update", entityType: "recipe", entityId: r.id, data: p.data });
  refresh(r.id);
  return { ok: true, message: "Modifié." };
}

/** Retirer un plat de la carte (ou l'y remettre). Les ventes passées restent. */
export async function toggleMenuItem(recipeId: string): Promise<FormState> {
  const { db, org, user } = await getContext("recipes");
  const [r] = await db.select().from(recipes).where(and(eq(recipes.id, recipeId), eq(recipes.organizationId, org.id)));
  if (!r?.menuItemId) return { ok: false, message: "Plat introuvable." };
  const [mi] = await db.update(menuItems).set({ isActive: sql`NOT ${menuItems.isActive}`, updatedAt: new Date() }).where(eq(menuItems.id, r.menuItemId)).returning();
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "menu_item.toggle", entityType: "menu_item", entityId: mi.id, data: { isActive: mi.isActive } });
  refresh(r.id);
  return { ok: true, message: mi.isActive ? "Plat remis à la carte." : "Plat retiré de la carte." };
}

const toNum = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", ".");
  return s === "" ? 0 : Number(s);
};

/**
 * Enregistrer les ingrédients. Chaque enregistrement crée une NOUVELLE version :
 * les ventes déjà faites gardent la recette qu'elles avaient ce jour-là.
 * Champs : ref_N ("p:<productId>" ou "r:<recipeId>"), qty_N, waste_N ; yieldQuantity.
 */
export async function saveRecipeLines(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("recipes");
  const recipeId = String(form.get("recipeId") ?? "");
  const [r] = await db.select().from(recipes).where(and(eq(recipes.id, recipeId), eq(recipes.organizationId, org.id)));
  if (!r) return refused(null, "Recette introuvable.");
  const yieldQuantity = toNum(form.get("yieldQuantity")) || 1;
  if (!(yieldQuantity > 0)) return refused(null, "Le nombre de portions doit être positif.");

  const prods = await db.select({ id: products.id }).from(products).where(eq(products.organizationId, org.id));
  const recs = await db.select({ id: recipes.id }).from(recipes).where(eq(recipes.organizationId, org.id));
  const merged = new Map<string, { productId?: string; subRecipeId?: string; quantity: number; wastePercent: number }>();
  for (const [k, val] of form) {
    if (!k.startsWith("ref_") || !val) continue;
    const i = k.slice(4);
    const [kind, id] = String(val).split(":");
    const quantity = toNum(form.get(`qty_${i}`));
    const wastePercent = toNum(form.get(`waste_${i}`));
    if (!Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(wastePercent) || wastePercent < 0 || wastePercent > 100) return refused(null, "Quantité ou perte invalide.");
    if (quantity === 0) continue; // 0 = line removed
    if (kind === "p" && !prods.some((p) => p.id === id)) return refused(null, "Produit inconnu.");
    if (kind === "r" && (!recs.some((x) => x.id === id) || id === r.id)) return refused(null, "Une recette ne peut pas se contenir elle-même.");
    const prev = merged.get(String(val));
    merged.set(String(val), { ...(kind === "p" ? { productId: id } : { subRecipeId: id }), quantity: (prev?.quantity ?? 0) + quantity, wastePercent });
  }
  const lines = [...merged.values()];

  // Refuse loops (A contains B which contains A) before saving anything.
  const b = await loadBook(db, org.id);
  b.book.set(r.id, { recipeId: r.id, yieldQuantity, lines });
  try {
    expandRecipe(b.book, r.id, 1);
  } catch (e) {
    if (e instanceof RecipeError) return refused(null, "Ces préparations se contiennent l'une l'autre. Retirez-en une.");
    throw e;
  }

  await db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`COALESCE(MAX(${recipeVersions.version}), 0)::int` }).from(recipeVersions).where(eq(recipeVersions.recipeId, r.id));
    const [v] = await tx.insert(recipeVersions).values({ recipeId: r.id, version: n + 1, yieldQuantity: String(yieldQuantity) }).returning();
    if (lines.length) await tx.insert(recipeItems).values(lines.map((l) => ({ recipeVersionId: v.id, productId: l.productId, subRecipeId: l.subRecipeId, quantity: String(l.quantity), wastePercent: String(l.wastePercent) })));
    await tx.update(recipes).set({ currentVersionId: v.id, updatedAt: new Date() }).where(eq(recipes.id, r.id));
    await tx.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "recipe.new_version", entityType: "recipe", entityId: r.id, data: { version: n + 1, lines } });
  });
  refresh(r.id);
  return { ok: true, message: "Recette enregistrée." };
}

const PHOTO = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

/** Photo already shrunk by the browser; refused above ~600 KB. */
export async function setMenuPhoto(recipeId: string, dataUrl: string | null): Promise<FormState> {
  const { db, org, user } = await getContext("recipes");
  const [r] = await db.select().from(recipes).where(and(eq(recipes.id, recipeId), eq(recipes.organizationId, org.id)));
  if (!r?.menuItemId) return { ok: false, message: "Plat introuvable." };
  if (dataUrl === null) {
    await db.delete(menuItemPhotos).where(eq(menuItemPhotos.menuItemId, r.menuItemId));
    await db.update(menuItems).set({ photoAt: null, updatedAt: new Date() }).where(eq(menuItems.id, r.menuItemId));
  } else {
    const m = PHOTO.exec(dataUrl);
    if (!m) return { ok: false, message: "Format d'image non pris en charge." };
    if (m[2].length > 800_000) return { ok: false, message: "Photo trop lourde. Choisissez une autre photo." };
    await db.insert(menuItemPhotos).values({ menuItemId: r.menuItemId, organizationId: org.id, mime: m[1], data: m[2] })
      .onConflictDoUpdate({ target: menuItemPhotos.menuItemId, set: { mime: m[1], data: m[2], updatedAt: new Date() } });
    await db.update(menuItems).set({ photoAt: new Date(), updatedAt: new Date() }).where(eq(menuItems.id, r.menuItemId));
  }
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: dataUrl ? "menu.photo" : "menu.photo.remove", entityType: "menu_item", entityId: r.menuItemId });
  refresh(r.id);
  revalidatePath("/commande");
  return { ok: true, message: dataUrl ? "Photo enregistrée." : "Photo retirée." };
}

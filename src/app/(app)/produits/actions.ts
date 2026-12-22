"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, categories, locations, products, suppliers, units } from "@/db/schema";
import { postMovements, StockError } from "@/domain/stock";
import { adjustToCount, cancelMovement, displayUnit, loadProduct, receiveStock, removeStock } from "@/domain/stock-ops";
import { checkSplit, setMainPlace, splitReceived, transferStock, type SplitPart } from "@/domain/stock-places";
import { purchasePriceToStockCost, purchaseToStock } from "@/domain/units";
import { formObject } from "@/lib/forms";
import { getContext } from "@/server/context";

export type FormState = { ok: boolean; message: string; errors?: Record<string, string>; values?: Record<string, string> } | null;

const NUMERIC = ["packs", "pricePerPack", "quantity", "counted", "perPack", "minStock", "initial"];
const amount = (msg = "Nombre invalide") => z.coerce.number({ message: msg });
const fail = (form: FormData, issues: z.core.$ZodIssue[]): FormState => {
  const errors: Record<string, string> = {};
  for (const i of issues) errors[String(i.path[0])] ??= i.message;
  return { ok: false, message: "Vérifiez les champs signalés.", errors, values: formObject(form, NUMERIC) };
};
const refresh = (id?: string) => {
  revalidatePath("/");
  revalidatePath("/produits");
  revalidatePath("/mouvements");
  revalidatePath("/pertes");
  revalidatePath("/materiel");
  if (id) revalidatePath(`/produits/${id}`);
};

async function run(form: FormData, fn: () => Promise<string>): Promise<FormState> {
  try {
    return { ok: true, message: await fn() };
  } catch (e) {
    // Business-rule refusals are shown to the user; anything else is a real bug.
    if (e instanceof StockError) return { ok: false, message: e.message, values: formObject(form, NUMERIC) };
    throw e;
  }
}

/* ── Entrée ── */
const InSchema = z.object({
  productId: z.string().uuid(),
  packs: amount().positive("Indiquez combien vous avez reçu"),
  pricePerPack: amount("Prix invalide").min(0, "Prix invalide"),
  reference: z.string().trim().max(80).optional(),
});

export async function stockIn(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const p = InSchema.safeParse(formObject(form, NUMERIC));
  if (!p.success) return fail(form, p.error.issues);
  // Optional split between places: fields s_<place id> and d, in kg / L / pieces.
  const typed = (v: FormDataEntryValue | null) => { const t = String(v ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", "."); return t === "" ? 0 : Number(t); };
  const raw = [...form.entries()].filter(([k]) => k.startsWith("s_")).map(([k, v]) => ({ locationId: k.slice(2), quantity: typed(v) }));
  const directRaw = typed(form.get("d"));
  if (raw.some((x) => !Number.isFinite(x.quantity) || x.quantity < 0) || !Number.isFinite(directRaw) || directRaw < 0) {
    return { ok: false, message: "Vérifiez les quantités de la répartition.", values: Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])) };
  }
  return run(form, async () => {
    const actor = { organizationId: org.id, restaurantId: resto.id, userId: user.id };
    const prod = await loadProduct(db, org.id, p.data.productId);
    const unit = displayUnit(prod.unit).factor;
    const parts: SplitPart[] = raw.filter((x) => x.quantity > 0).map((x) => ({ locationId: x.locationId, quantity: x.quantity * unit }));
    const direct = directRaw * unit;
    const split = parts.length > 0 || direct > 0;
    // Checked before saving: a refused split must not leave the entry saved alone.
    if (split) await checkSplit(db, org.id, purchaseToStock(p.data.packs, Number(prod.conversionFactor)), parts, direct, prod.id);
    const m = await receiveStock(db, actor, p.data);
    if (split) await splitReceived(db, actor, { productId: prod.id, parts, direct });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "stock.in", entityType: "stock_movement", entityId: m.id, data: p.data });
    refresh(p.data.productId);
    return split ? "Entrée enregistrée et répartie entre les lieux." : "Entrée enregistrée. Le stock est à jour.";
  });
}

/* ── Sortie ── */
const OutSchema = z.object({
  productId: z.string().uuid(),
  quantity: amount().positive("Indiquez la quantité"),
  reason: z.enum(["USED", "EXPIRED", "SPOILED", "PREPARATION", "OVERPRODUCTION", "BROKEN", "LOST", "OTHER"], { message: "Choisissez une raison" }),
  notes: z.string().trim().max(200).optional(),
});

export async function stockOut(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const p = OutSchema.safeParse(formObject(form, NUMERIC));
  if (!p.success) return fail(form, p.error.issues);
  return run(form, async () => {
    const prod = await loadProduct(db, org.id, p.data.productId);
    const m = await removeStock(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      ...p.data, quantity: p.data.quantity * displayUnit(prod.unit).factor, notes: p.data.notes || undefined,
    });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "stock.out", entityType: "stock_movement", entityId: m.id, data: p.data });
    refresh(p.data.productId);
    return "Sortie enregistrée. Le stock est à jour.";
  });
}

/* ── Correction après comptage ── */
const CountSchema = z.object({
  productId: z.string().uuid(),
  counted: amount().min(0, "La quantité ne peut pas être négative"),
  notes: z.string().trim().max(200).optional(),
});

export async function stockCount(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  if (String(form.get("counted") ?? "").trim() === "") return { ok: false, message: "Vérifiez les champs signalés.", errors: { counted: "Indiquez la quantité comptée" }, values: formObject(form, NUMERIC) };
  const p = CountSchema.safeParse(formObject(form, NUMERIC));
  if (!p.success) return fail(form, p.error.issues);
  return run(form, async () => {
    const prod = await loadProduct(db, org.id, p.data.productId);
    const m = await adjustToCount(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      productId: prod.id, countedQuantity: p.data.counted * displayUnit(prod.unit).factor, notes: p.data.notes || undefined,
    });
    if (m) await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "stock.count", entityType: "stock_movement", entityId: m.id, data: p.data });
    refresh(prod.id);
    return m ? "Stock corrigé. L'écart est noté dans l'historique." : "Le compte est juste : rien à corriger.";
  });
}

/* ── Nouveau produit ── */
const ProductSchema = z.object({
  name: z.string().trim().min(2, "Donnez un nom au produit"),
  categoryId: z.string({ message: "Choisissez une famille" }).uuid("Choisissez une famille"),
  measure: z.enum(["g", "ml", "pc"], { message: "Choisissez comment le compter" }),
  purchaseUnitLabel: z.string().trim().min(2, "Ex. Carton, Sac, Bidon"),
  perPack: amount().positive("Indiquez le contenu d'un colis"),
  pricePerPack: amount("Prix invalide").min(0, "Prix invalide"),
  minStock: amount().min(0, "Nombre invalide"),
  initial: amount().min(0, "Nombre invalide"),
  supplierId: z.string().uuid().optional().or(z.literal("")),
  equipment: z.string().optional(),
});

export async function createProduct(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const p = ProductSchema.safeParse(formObject(form, NUMERIC));
  if (!p.success) return fail(form, p.error.issues);
  const d = p.data;
  const [cat] = await db.select().from(categories).where(and(eq(categories.id, d.categoryId), eq(categories.organizationId, org.id)));
  if (!cat) return { ok: false, message: "Famille inconnue.", values: formObject(form, NUMERIC) };
  if (d.supplierId) {
    const [sup] = await db.select().from(suppliers).where(and(eq(suppliers.id, d.supplierId), eq(suppliers.organizationId, org.id)));
    if (!sup) return { ok: false, message: "Fournisseur inconnu.", values: formObject(form, NUMERIC) };
  }
  const [unit] = await db.select().from(units).where(eq(units.code, d.measure));
  const [loc] = await db.select().from(locations).where(and(eq(locations.restaurantId, resto.id), eq(locations.isActive, true))).orderBy(asc(locations.createdAt)).limit(1);
  const big = displayUnit(d.measure).factor; // kg → g, L → ml
  const factor = d.perPack * big;

  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(products).where(eq(products.organizationId, org.id));
  const sku = `${cat.key.slice(0, 3)}-${String(n + 1).padStart(3, "0")}-${Date.now().toString(36).slice(-3).toUpperCase()}`;

  const created = await db.transaction(async (tx) => {
    const [row] = await tx.insert(products).values({
      organizationId: org.id, categoryId: cat.id, name: d.name, sku, stockUnitId: unit.id, purchaseUnitLabel: d.purchaseUnitLabel,
      conversionFactor: String(factor), minStock: String(d.minStock * big), preferredSupplierId: d.supplierId || null,
      defaultLocationId: loc.id, avgCost: String(purchasePriceToStockCost(d.pricePerPack, factor)),
      trackingMethod: d.equipment ? "REUSABLE_ASSET" : d.measure === "pc" ? "DIRECT_UNIT" : "RECIPE_INGREDIENT",
    }).returning();
    if (d.initial > 0) {
      await postMovements(tx, [{
        organizationId: org.id, restaurantId: resto.id, locationId: loc.id, productId: row.id, type: "OPENING_BALANCE",
        quantity: d.initial * big, unitCost: purchasePriceToStockCost(d.pricePerPack, factor), reference: "Stock de départ", userId: user.id, sourceType: "OPENING",
      }]);
    }
    await tx.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "product.create", entityType: "product", entityId: row.id, data: d });
    return row;
  });
  refresh(created.id);
  return { ok: true, message: `« ${d.name} » ajouté au stock.` };
}

/* ── Modifier un produit ── */
const EditSchema = z.object({
  productId: z.string().uuid(),
  name: z.string().trim().min(2, "Donnez un nom au produit"),
  categoryId: z.string().uuid("Choisissez une famille"),
  purchaseUnitLabel: z.string().trim().min(2, "Ex. Carton, Sac, Bidon"),
  minStock: amount().min(0, "Nombre invalide"),
  supplierId: z.string().uuid().optional().or(z.literal("")),
});

export async function updateProduct(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("stock");
  const p = EditSchema.safeParse(formObject(form, NUMERIC));
  if (!p.success) return fail(form, p.error.issues);
  const d = p.data;
  const prod = await loadProduct(db, org.id, d.productId).catch(() => null);
  if (!prod) return { ok: false, message: "Produit introuvable." };
  const [cat] = await db.select().from(categories).where(and(eq(categories.id, d.categoryId), eq(categories.organizationId, org.id)));
  if (!cat) return { ok: false, message: "Famille inconnue.", values: formObject(form, NUMERIC) };
  if (d.supplierId) {
    const [sup] = await db.select().from(suppliers).where(and(eq(suppliers.id, d.supplierId), eq(suppliers.organizationId, org.id)));
    if (!sup) return { ok: false, message: "Fournisseur inconnu.", values: formObject(form, NUMERIC) };
  }
  await db.update(products).set({
    name: d.name, categoryId: d.categoryId, purchaseUnitLabel: d.purchaseUnitLabel,
    minStock: String(d.minStock * displayUnit(prod.unit).factor), preferredSupplierId: d.supplierId || null, updatedAt: new Date(),
  }).where(eq(products.id, prod.id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "product.update", entityType: "product", entityId: prod.id, data: d });
  refresh(prod.id);
  return { ok: true, message: "Produit modifié." };
}

/** Retirer un produit de la liste. Son historique est conservé ; refusé s'il reste du stock. */
export async function archiveProduct(productId: string): Promise<FormState> {
  const { db, org, user } = await getContext("stock");
  const prod = await loadProduct(db, org.id, productId).catch(() => null);
  if (!prod) return { ok: false, message: "Produit introuvable." };
  if (prod.quantity > 0) return { ok: false, message: "Il reste du stock. Sortez-le ou corrigez-le à zéro avant de retirer le produit." };
  await db.update(products).set({ isActive: false, updatedAt: new Date() }).where(eq(products.id, prod.id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "product.archive", entityType: "product", entityId: prod.id, data: { name: prod.name } });
  refresh(prod.id);
  return { ok: true, message: `« ${prod.name} » retiré de la liste.` };
}

/** Annuler une saisie faite par erreur. */
export async function undoMovement(movementId: string): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  try {
    const rev = await cancelMovement(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, movementId);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "stock.cancel", entityType: "stock_movement", entityId: rev!.id, data: { cancelled: movementId } });
    refresh(rev!.productId);
    revalidatePath("/pertes");
    return { ok: true, message: "Saisie annulée. Le stock est revenu comme avant." };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

/* ── Lieux de stockage : déplacer, lieu principal ── */
const MoveSchema = z.object({
  productId: z.string().uuid(),
  from: z.string({ message: "Choisissez le lieu de départ" }).uuid("Choisissez le lieu de départ"),
  to: z.string({ message: "Choisissez le lieu d'arrivée" }).uuid("Choisissez le lieu d'arrivée"),
  quantity: amount().positive("Indiquez la quantité"),
});

export async function moveStock(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const p = MoveSchema.safeParse(formObject(form, NUMERIC));
  if (!p.success) return fail(form, p.error.issues);
  if (p.data.from === p.data.to) return { ok: false, message: "Vérifiez les champs signalés.", errors: { to: "Choisissez un autre lieu que le départ" }, values: formObject(form, NUMERIC) };
  return run(form, async () => {
    const prod = await loadProduct(db, org.id, p.data.productId);
    const du = displayUnit(prod.unit);
    const [m] = await transferStock(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      productId: prod.id, fromLocationId: p.data.from, toLocationId: p.data.to, quantity: p.data.quantity * du.factor,
    });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "stock.transfer", entityType: "stock_movement", entityId: m.id, data: p.data });
    refresh(p.data.productId);
    return `${String(p.data.quantity).replace(".", ",")} ${du.label} déplacé${du.label === "pièces" && p.data.quantity > 1 ? "es" : ""}.`;
  });
}

export async function changeMainPlace(productId: string, locationId: string): Promise<FormState> {
  const { db, org, user } = await getContext("stock");
  try {
    await setMainPlace(db, org.id, productId, locationId);
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "product.main_place", entityType: "product", entityId: productId, data: { locationId } });
  refresh(productId);
  return { ok: true, message: "Lieu principal changé." };
}

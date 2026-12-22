"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auditLogs, categories, inventoryCountItems, inventoryCounts, products, units } from "@/db/schema";
import { approveCount, startCount } from "@/domain/operations";
import { StockError } from "@/domain/stock";
import { displayUnit } from "@/domain/stock-ops";
import { getContext } from "@/server/context";
import { refused, type FormState } from "@/server/form";

export async function newCount(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const categoryId = String(form.get("categoryId") ?? "");
  if (categoryId) {
    const [c] = await db.select().from(categories).where(and(eq(categories.id, categoryId), eq(categories.organizationId, org.id)));
    if (!c) return refused(null, "Famille inconnue.");
  }
  const placeId = String(form.get("placeId") ?? "");
  if (placeId && !/^[0-9a-f-]{36}$/i.test(placeId)) return refused(null, "Lieu inconnu.");
  let id: string;
  try {
    id = (await startCount(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, categoryId || undefined, undefined, placeId || undefined)).id;
  } catch (e) {
    if (e instanceof StockError) return refused(null, e.message);
    throw e;
  }
  revalidatePath("/inventaires");
  redirect(`/inventaires/${id}`);
}

/** Enregistre les quantités comptées (champs c_<itemId>, en kg / L / pièces). `finish=1` valide l'inventaire. */
export async function saveCount(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const countId = String(form.get("countId") ?? "");
  const [count] = await db.select().from(inventoryCounts).where(and(eq(inventoryCounts.id, countId), eq(inventoryCounts.organizationId, org.id)));
  if (!count) return refused(null, "Inventaire introuvable.");
  if (count.status !== "IN_PROGRESS") return refused(null, "Cet inventaire est déjà terminé.");
  const items = await db.select({ i: inventoryCountItems, unit: units.code }).from(inventoryCountItems)
    .innerJoin(products, eq(products.id, inventoryCountItems.productId)).innerJoin(units, eq(units.id, products.stockUnitId))
    .where(eq(inventoryCountItems.inventoryCountId, count.id));
  const updates: { id: string; value: string | null }[] = [];
  for (const { i, unit } of items) {
    const raw = String(form.get(`c_${i.id}`) ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", ".");
    if (raw === "") { updates.push({ id: i.id, value: null }); continue; }
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0) return refused(null, "Une quantité comptée est invalide.");
    updates.push({ id: i.id, value: String(Math.round(v * displayUnit(unit).factor * 10000) / 10000) });
  }
  await db.transaction(async (tx) => {
    for (const u of updates) await tx.update(inventoryCountItems).set({ countedQuantity: u.value, updatedAt: new Date() }).where(eq(inventoryCountItems.id, u.id));
  });
  if (form.get("finish") !== "1") {
    revalidatePath(`/inventaires/${count.id}`);
    return { ok: true, message: "Comptage enregistré. Vous pouvez continuer plus tard." };
  }
  try {
    const r = await approveCount(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, count.id);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "count.approve", entityType: "inventory_count", entityId: count.id, data: r });
    for (const p of ["/inventaires", `/inventaires/${count.id}`, "/produits", "/mouvements", "/"]) revalidatePath(p);
    return { ok: true, message: `Inventaire validé : ${r.counted} produits comptés, ${r.adjusted} corrigés.` };
  } catch (e) {
    if (e instanceof StockError) return refused(null, e.message);
    throw e;
  }
}

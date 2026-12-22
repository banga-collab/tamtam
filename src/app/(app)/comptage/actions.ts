"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auditLogs, products, units } from "@/db/schema";
import { StockError } from "@/domain/stock";
import { displayUnit } from "@/domain/stock-ops";
import { quickCount } from "@/domain/stock-plus";
import { getContext } from "@/server/context";
import { refused, type FormState } from "@/server/form";

/** Comptage rapide : champs c_<productId> en kg / L / pièces. Les champs vides ne changent rien. */
export async function saveQuickCount(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("stock");
  const list = await db.select({ id: products.id, unit: units.code }).from(products).innerJoin(units, eq(units.id, products.stockUnitId))
    .where(and(eq(products.organizationId, org.id), eq(products.isActive, true), eq(products.quickCount, true)));
  const entries: { productId: string; counted: number }[] = [];
  for (const p of list) {
    const raw = String(form.get(`c_${p.id}`) ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", ".");
    if (raw === "") continue;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0) return refused(null, "Une quantité comptée est invalide.");
    entries.push({ productId: p.id, counted: v * displayUnit(p.unit).factor });
  }
  if (entries.length === 0) return refused(null, "Écrivez au moins une quantité.");
  const lieu = String(form.get("lieu") ?? "");
  const placeId = /^[0-9a-f-]{36}$/i.test(lieu) ? lieu : undefined;
  let id: string;
  try {
    const r = await quickCount(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, entries, placeId);
    id = r.countId;
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "count.quick", entityType: "inventory_count", entityId: id, data: { counted: r.counted, adjusted: r.adjusted } });
  } catch (e) {
    if (e instanceof StockError) return refused(null, e.message);
    throw e;
  }
  for (const p of ["/comptage", "/ecarts", "/produits", "/mouvements", "/inventaires", "/"]) revalidatePath(p);
  redirect(`/comptage?fait=${id}${placeId ? `&lieu=${placeId}` : ""}`);
}

/** Choix des produits du comptage rapide : cases k_<productId>. */
export async function saveQuickList(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("stock");
  const all = await db.select({ id: products.id }).from(products).where(and(eq(products.organizationId, org.id), eq(products.isActive, true)));
  const on = all.filter((p) => form.get(`k_${p.id}`) === "on").map((p) => p.id);
  await db.update(products).set({ quickCount: false }).where(eq(products.organizationId, org.id));
  if (on.length) await db.update(products).set({ quickCount: true }).where(and(eq(products.organizationId, org.id), inArray(products.id, on)));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "count.quick_list", entityType: "product", data: { count: on.length } });
  revalidatePath("/comptage");
  redirect("/comptage");
}

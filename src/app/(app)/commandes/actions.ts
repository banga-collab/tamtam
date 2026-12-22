"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auditLogs, products, purchaseOrderItems, purchaseOrders, suppliers, units } from "@/db/schema";
import { displayUnit } from "@/domain/stock-ops";
import { checkSplit, listPlaces, splitReceived, type SplitPart } from "@/domain/stock-places";
import { receiveDelivery, type DeliveryLine } from "@/domain/operations";
import { StockError } from "@/domain/stock";
import { getContext } from "@/server/context";
import { refused, type FormState } from "@/server/form";

const toNum = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", ".");
  return s === "" ? 0 : Number(s);
};
const refresh = () => {
  for (const p of ["/commandes", "/produits", "/mouvements", "/fournisseurs", "/", "/rapports"]) revalidatePath(p);
};

/** Nouvelle commande : une ligne par produit dont la quantité est remplie (champs q_<id> et p_<id>). */
export async function createOrder(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("purchases");
  const supplierId = String(form.get("supplierId") ?? "");
  const [sup] = await db.select().from(suppliers).where(and(eq(suppliers.id, supplierId), eq(suppliers.organizationId, org.id)));
  if (!sup) return refused(null, "Choisissez un fournisseur.");
  const prods = await db.select().from(products).where(and(eq(products.organizationId, org.id), eq(products.isActive, true)));
  const lines: { productId: string; quantity: number; unitPrice: number }[] = [];
  for (const p of prods) {
    const q = toNum(form.get(`q_${p.id}`));
    const price = toNum(form.get(`p_${p.id}`));
    if (!Number.isFinite(q) || q < 0 || !Number.isFinite(price) || price < 0) return refused(null, `Quantité ou prix invalide pour « ${p.name} ».`);
    if (q > 0) lines.push({ productId: p.id, quantity: q, unitPrice: price });
  }
  if (lines.length === 0) return refused(null, "Indiquez une quantité pour au moins un produit.");
  const expectedAt = String(form.get("expectedAt") ?? "");
  const id = await db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(purchaseOrders).where(eq(purchaseOrders.organizationId, org.id));
    const [po] = await tx.insert(purchaseOrders).values({
      organizationId: org.id, restaurantId: resto.id, supplierId: sup.id, number: `BC-${String(n + 1).padStart(4, "0")}`, status: "SUBMITTED",
      expectedAt: /^\d{4}-\d{2}-\d{2}$/.test(expectedAt) ? expectedAt : null, notes: String(form.get("notes") ?? "").trim() || null, createdBy: user.id,
    }).returning();
    await tx.insert(purchaseOrderItems).values(lines.map((l) => ({ purchaseOrderId: po.id, productId: l.productId, quantity: String(l.quantity), unitPrice: String(l.unitPrice) })));
    await tx.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "purchase_order.create", entityType: "purchase_order", entityId: po.id, data: { supplier: sup.name, lines } });
    return po.id;
  });
  refresh();
  redirect(`/commandes/${id}`);
}

/** Réception : champs r_<itemId> (colis reçus) et p_<itemId> (prix du colis). Le stock monte ici. */
export async function receiveOrder(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("purchases");
  const orderId = String(form.get("orderId") ?? "");
  const [po] = await db.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, orderId), eq(purchaseOrders.organizationId, org.id)));
  if (!po) return refused(null, "Commande introuvable.");
  if (po.status === "RECEIVED" || po.status === "CANCELLED") return refused(null, "Cette commande est déjà terminée.");
  const items = await db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, po.id));
  const lines: DeliveryLine[] = [];
  // Parts sent to other places or used at once, typed in kg / L / pièces.
  const places = await listPlaces(db, org.id);
  const info = await db.select({ id: products.id, unit: units.code, factor: products.conversionFactor }).from(products).innerJoin(units, eq(units.id, products.stockUnitId)).where(eq(products.organizationId, org.id));
  const splits: { productId: string; received: number; parts: SplitPart[]; direct: number }[] = [];
  for (const i of items) {
    const packs = toNum(form.get(`r_${i.id}`));
    const price = toNum(form.get(`p_${i.id}`));
    if (!Number.isFinite(packs) || packs < 0 || !Number.isFinite(price) || price < 0) return refused(null, "Quantité ou prix invalide.");
    if (packs > 0) lines.push({ productId: i.productId, packs, pricePerPack: price, purchaseOrderItemId: i.id, orderedPacks: Number(i.quantity) });
    const prod = info.find((x) => x.id === i.productId);
    if (!prod) continue;
    const k = displayUnit(prod.unit).factor;
    const field = (name: string) => (String(form.get(name) ?? "").trim() === "" ? 0 : toNum(form.get(name)));
    const parts = places.map((pl) => ({ locationId: pl.id, quantity: field(`s_${i.id}_${pl.id}`) * k }));
    const direct = field(`d_${i.id}`) * k;
    if (parts.some((x) => !Number.isFinite(x.quantity) || x.quantity < 0) || !Number.isFinite(direct) || direct < 0) return refused(null, "Une quantité à répartir est invalide.");
    const kept = parts.filter((x) => x.quantity > 0);
    if (kept.length || direct > 0) splits.push({ productId: i.productId, received: packs * Number(prod.factor), parts: kept, direct });
  }
  try {
    for (const sp of splits) await checkSplit(db, org.id, sp.received, sp.parts, sp.direct, sp.productId);
    const receipt = await receiveDelivery(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      supplierId: po.supplierId, purchaseOrderId: po.id, lines, reference: String(form.get("reference") ?? ""),
    });
    for (const sp of splits) await splitReceived(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, { productId: sp.productId, parts: sp.parts, direct: sp.direct });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "goods_receipt.validate", entityType: "goods_receipt", entityId: receipt.id, data: { order: po.number, lines } });
  } catch (e) {
    if (e instanceof StockError) return refused(null, e.message);
    throw e;
  }
  refresh();
  revalidatePath(`/commandes/${po.id}`);
  return { ok: true, message: "Livraison reçue. Le stock est à jour." };
}

/** Annuler une commande dont rien n'a encore été reçu. */
export async function cancelOrder(orderId: string): Promise<FormState> {
  const { db, org, user } = await getContext("purchases");
  const [po] = await db.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, orderId), eq(purchaseOrders.organizationId, org.id)));
  if (!po) return { ok: false, message: "Commande introuvable." };
  if (po.status !== "SUBMITTED" && po.status !== "DRAFT") return { ok: false, message: "Une livraison a déjà été reçue pour cette commande." };
  await db.update(purchaseOrders).set({ status: "CANCELLED", updatedAt: new Date() }).where(eq(purchaseOrders.id, po.id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "purchase_order.cancel", entityType: "purchase_order", entityId: po.id, data: { number: po.number } });
  refresh();
  revalidatePath(`/commandes/${po.id}`);
  return { ok: true, message: "Commande annulée." };
}

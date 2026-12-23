"use server";

import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, customerOrders, menuItems, saleItems, sales } from "@/db/schema";
import { cancelSale, recordSale } from "@/domain/operations";
import { StockError } from "@/domain/stock";
import { getContext } from "@/server/context";
import type { FormState } from "@/server/form";

const refresh = () => { for (const p of ["/caisse/tickets", "/caisse/cloture", "/ventes", "/", "/produits", "/mouvements", "/rapports"]) revalidatePath(p); };

const Schema = z.object({
  /** Made by the screen for each ticket: a double tap cannot create two sales. */
  clientId: z.string().uuid(),
  lines: z.array(z.object({ menuItemId: z.string().uuid(), quantity: z.number().int().min(1).max(999) })).min(1).max(200),
  paymentMethod: z.enum(["CASH", "CARD"]),
  orderType: z.enum(["SUR_PLACE", "EMPORTER"]),
  tableLabel: z.string().trim().max(20).optional(),
  received: z.number().finite().min(0).max(1_000_000).optional(),
  discount: z.object({ kind: z.enum(["PERCENT", "AMOUNT"]), value: z.number().finite().positive().max(1_000_000) }).optional(),
  /** The tablet order being paid, if any. */
  orderId: z.string().uuid().optional(),
});

export interface Ticket {
  id: string;
  number: number | null;
  at: string;
  lines: { name: string; quantity: number; unitPrice: number }[];
  total: number;
  paymentMethod: string | null;
  orderType: string | null;
  tableLabel: string | null;
  received: number | null;
  change: number | null;
  discount: number;
  discountLabel: string | null;
}

async function loadTicket(db: Awaited<ReturnType<typeof getContext>>["db"], orgId: string, saleId: string): Promise<Ticket | null> {
  const [s] = await db.select().from(sales).where(and(eq(sales.id, saleId), eq(sales.organizationId, orgId)));
  if (!s) return null;
  const items = await db.select({ q: saleItems.quantity, p: saleItems.unitPrice, lp: saleItems.listPrice, name: menuItems.name }).from(saleItems)
    .leftJoin(menuItems, eq(menuItems.id, saleItems.menuItemId)).where(eq(saleItems.saleId, s.id));
  const total = Number(s.total);
  const received = s.cashReceived === null ? null : Number(s.cashReceived);
  return {
    id: s.id, number: s.ticketNumber, at: s.soldAt.toISOString(), total, paymentMethod: s.paymentMethod, orderType: s.orderType, tableLabel: s.tableLabel,
    lines: items.map((i) => ({ name: i.name ?? "Article", quantity: Number(i.q), unitPrice: Number(i.lp ?? i.p) })),
    discount: Number(s.discountAmount), discountLabel: s.discountLabel,
    received, change: received === null ? null : Math.round((received - total) * 100) / 100,
  };
}

/** Encaisser : enregistre la vente au prix de la carte et sort les ingrédients du stock. */
export async function checkout(input: unknown): Promise<{ ok: true; ticket: Ticket } | { ok: false; message: string }> {
  const { db, org, resto, user } = await getContext("sales");
  const p = Schema.safeParse(input);
  if (!p.success) return { ok: false, message: "Ticket invalide. Recommencez." };
  const d = p.data;
  // Prices always come from the menu, never from the screen.
  const menu = await db.select().from(menuItems).where(and(eq(menuItems.organizationId, org.id), inArray(menuItems.id, d.lines.map((l) => l.menuItemId))));
  let total = 0;
  for (const l of d.lines) {
    const m = menu.find((x) => x.id === l.menuItemId);
    if (!m || !m.isActive) return { ok: false, message: "Un article n'est plus à la carte. Retirez-le du ticket." };
    total += Number(m.sellingPrice) * l.quantity;
  }
  total = Math.round(total * 100) / 100;
  let discount: { amount: number; label: string } | undefined;
  if (d.discount) {
    if (d.discount.kind === "PERCENT" && d.discount.value > 100) return { ok: false, message: "La remise ne peut pas dépasser 100 %." };
    const amount = d.discount.kind === "PERCENT" ? Math.round(total * d.discount.value) / 100 : Math.round(d.discount.value * 100) / 100;
    if (amount > total + 1e-9) return { ok: false, message: "La remise dépasse le total du ticket." };
    discount = { amount, label: d.discount.kind === "PERCENT" ? (d.discount.value === 100 ? "Offert" : `${String(d.discount.value).replace(".", ",")} %`) : "Montant" };
    total = Math.round((total - amount) * 100) / 100;
  }
  if (d.paymentMethod === "CASH" && d.received !== undefined && d.received + 1e-9 < total) return { ok: false, message: "Le montant reçu est inférieur au total." };
  try {
    const r = await recordSale(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      lines: d.lines, discount, source: "POS", externalId: d.clientId, reference: "Caisse", numbered: true,
      paymentMethod: d.paymentMethod, orderType: d.orderType, tableLabel: d.tableLabel, cashReceived: d.paymentMethod === "CASH" ? d.received ?? total : undefined,
    });
    let id = r.sale?.id;
    if (r.duplicate) {
      const [same] = await db.select({ id: sales.id }).from(sales).where(and(eq(sales.organizationId, org.id), eq(sales.source, "POS"), eq(sales.externalId, d.clientId)));
      id = same?.id;
    } else {
      await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "pos.checkout", entityType: "sale", entityId: id, data: { total, paymentMethod: d.paymentMethod, discount } });
    }
    if (id && d.orderId) {
      await db.update(customerOrders).set({ status: "PAID", saleId: id, updatedAt: new Date() })
        .where(and(eq(customerOrders.id, d.orderId), eq(customerOrders.organizationId, org.id), inArray(customerOrders.status, OPEN)));
    }
    const ticket = id ? await loadTicket(db, org.id, id) : null;
    if (!ticket) return { ok: false, message: "Vente introuvable." };
    refresh();
    return { ok: true, ticket };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

/** Annuler un ticket : il reste dans la liste, marqué annulé, et les ingrédients reviennent en stock. */
export async function voidTicket(saleId: string): Promise<FormState> {
  const { db, org, resto, user } = await getContext("sales");
  try {
    await cancelSale(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, saleId);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "pos.void", entityType: "sale", entityId: saleId });
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
  refresh();
  return { ok: true, message: "Ticket annulé." };
}

/** An order waits for the waiter (PENDING), then for the payment (CONFIRMED). */
const OPEN = ["PENDING", "CONFIRMED"];

export interface PendingOrder {
  id: string;
  /** true once a waiter has checked it with the customer. */
  confirmed: boolean;
  number: number;
  orderType: string;
  tableLabel: string | null;
  total: number;
  at: string;
  lines: { menuItemId: string; name: string; quantity: number; unitPrice: number }[];
}

/** Orders sent from the customer tablet and not paid yet. The till asks every few seconds. */
export async function pendingOrders(): Promise<PendingOrder[]> {
  const { db, org } = await getContext("sales");
  const rows = await db.select().from(customerOrders)
    .where(and(eq(customerOrders.organizationId, org.id), inArray(customerOrders.status, OPEN)))
    .orderBy(asc(customerOrders.createdAt)).limit(50);
  return rows.map(toOrder);
}

type OrderRow = typeof customerOrders.$inferSelect;
const toOrder = (o: OrderRow): PendingOrder => ({ id: o.id, confirmed: o.status === "CONFIRMED", number: o.number, orderType: o.orderType, tableLabel: o.tableLabel, total: Number(o.total), at: o.createdAt.toISOString(), lines: o.lines });

const Confirm = z.object({
  orderId: z.string().uuid(),
  lines: z.array(z.object({ menuItemId: z.string().uuid(), quantity: z.number().int().min(1).max(50) })).min(1).max(60),
});

/**
 * The waiter confirms a tablet order, as sent or after changing it with the customer.
 * Names and prices are read again from the menu: the screen only says what and how many.
 */
export async function confirmOrder(input: unknown): Promise<{ ok: true; order: PendingOrder } | { ok: false; message: string }> {
  const { db, org, user } = await getContext("sales");
  const p = Confirm.safeParse(input);
  if (!p.success) return { ok: false, message: "Gardez au moins un article, ou refusez la commande." };
  const wanted = new Map<string, number>();
  for (const l of p.data.lines) wanted.set(l.menuItemId, (wanted.get(l.menuItemId) ?? 0) + l.quantity);
  const menu = await db.select().from(menuItems).where(and(eq(menuItems.organizationId, org.id), inArray(menuItems.id, [...wanted.keys()])));
  const lines: OrderRow["lines"] = [];
  let total = 0;
  for (const [id, quantity] of wanted) {
    const m = menu.find((x) => x.id === id);
    if (!m || !m.isActive) return { ok: false, message: "Un article n'est plus à la carte. Retirez-le de la commande." };
    const unitPrice = Number(m.sellingPrice);
    total += unitPrice * quantity;
    lines.push({ menuItemId: m.id, name: m.name, quantity, unitPrice });
  }
  const [before] = await db.select().from(customerOrders).where(and(eq(customerOrders.id, p.data.orderId), eq(customerOrders.organizationId, org.id)));
  const [row] = await db.update(customerOrders).set({ status: "CONFIRMED", lines, total: String(Math.round(total * 100) / 100), updatedAt: new Date() })
    .where(and(eq(customerOrders.id, p.data.orderId), eq(customerOrders.organizationId, org.id), inArray(customerOrders.status, OPEN))).returning();
  if (!row) return { ok: false, message: "Commande déjà payée ou refusée." };
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "order.confirm", entityType: "customer_order", entityId: row.id, data: { before: before?.lines, after: lines } });
  return { ok: true, order: toOrder(row) };
}

const Keep = z.object({
  /** Given when an open order is changed; absent for a new one. */
  orderId: z.string().uuid().optional(),
  orderType: z.enum(["SUR_PLACE", "EMPORTER"]),
  tableLabel: z.string().trim().max(10).regex(/^[0-9A-Za-z -]*$/).optional(),
  lines: z.array(z.object({ menuItemId: z.string().uuid(), quantity: z.number().int().min(1).max(50) })).min(1).max(60),
});

/**
 * An order taken at the till and kept open: nothing is paid and nothing leaves the stock yet.
 * The same action saves a change to an open order (more articles, other quantities, another table).
 */
export async function keepOrder(input: unknown): Promise<{ ok: true; order: PendingOrder } | { ok: false; message: string }> {
  const { db, org, resto, user } = await getContext("sales");
  const p = Keep.safeParse(input);
  if (!p.success) return { ok: false, message: "Ajoutez au moins un article. Le numéro de table : chiffres ou lettres seulement." };
  const d = p.data;
  const wanted = new Map<string, number>();
  for (const l of d.lines) wanted.set(l.menuItemId, (wanted.get(l.menuItemId) ?? 0) + l.quantity);
  const menu = await db.select().from(menuItems).where(and(eq(menuItems.organizationId, org.id), inArray(menuItems.id, [...wanted.keys()])));
  const lines: OrderRow["lines"] = [];
  let total = 0;
  for (const [id, quantity] of wanted) {
    const m = menu.find((x) => x.id === id);
    if (!m || !m.isActive) return { ok: false, message: "Un article n'est plus à la carte. Retirez-le de la commande." };
    const unitPrice = Number(m.sellingPrice);
    total += unitPrice * quantity;
    lines.push({ menuItemId: m.id, name: m.name, quantity, unitPrice });
  }
  const values = { status: "CONFIRMED", orderType: d.orderType, tableLabel: d.orderType === "SUR_PLACE" && d.tableLabel ? d.tableLabel : null, lines, total: String(Math.round(total * 100) / 100) };

  if (d.orderId) {
    const [row] = await db.update(customerOrders).set({ ...values, updatedAt: new Date() })
      .where(and(eq(customerOrders.id, d.orderId), eq(customerOrders.organizationId, org.id), inArray(customerOrders.status, OPEN))).returning();
    if (!row) return { ok: false, message: "Commande déjà payée ou refusée." };
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "order.change", entityType: "customer_order", entityId: row.id, data: { lines } });
    return { ok: true, order: toOrder(row) };
  }
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const row = await db.transaction(async (tx) => {
    const [last] = await tx.select({ n: sql<number>`COALESCE(MAX(${customerOrders.number}), 0)::int` }).from(customerOrders)
      .where(and(eq(customerOrders.organizationId, org.id), gte(customerOrders.createdAt, dayStart)));
    const [created] = await tx.insert(customerOrders).values({ organizationId: org.id, restaurantId: resto.id, number: last.n + 1, ...values }).returning();
    return created;
  });
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "order.keep", entityType: "customer_order", entityId: row.id, data: { lines } });
  return { ok: true, order: toOrder(row) };
}

export async function rejectOrder(orderId: string): Promise<FormState> {
  const { db, org, user } = await getContext("sales");
  const done = await db.update(customerOrders).set({ status: "CANCELLED", updatedAt: new Date() })
    .where(and(eq(customerOrders.id, orderId), eq(customerOrders.organizationId, org.id), inArray(customerOrders.status, OPEN))).returning();
  if (done.length === 0) return { ok: false, message: "Commande déjà traitée." };
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "order.reject", entityType: "customer_order", entityId: orderId });
  return { ok: true, message: "Commande refusée." };
}

"use server";

import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { customerOrders, menuItems } from "@/db/schema";
import { kioskPlace } from "@/server/kiosk";

/** Prices come from the menu, never from the tablet. */
const Order = z.object({
  orderType: z.enum(["SUR_PLACE", "EMPORTER"]),
  tableLabel: z.string().trim().max(10).regex(/^[0-9A-Za-z -]*$/).optional(),
  lines: z.array(z.object({ menuItemId: z.string().uuid(), quantity: z.number().int().min(1).max(20) })).min(1).max(40),
});

export async function placeOrder(input: unknown): Promise<{ ok: true; number: number } | { ok: false; message: string }> {
  const place = await kioskPlace();
  if (!place) return { ok: false, message: "Le restaurant n'est pas configuré." };
  const { db, org, resto } = place;
  const p = Order.safeParse(input);
  if (!p.success) return { ok: false, message: "Commande invalide. Recommencez." };
  const d = p.data;

  const menu = await db.select().from(menuItems)
    .where(and(eq(menuItems.organizationId, org.id), inArray(menuItems.id, d.lines.map((l) => l.menuItemId))));
  const lines: { menuItemId: string; name: string; quantity: number; unitPrice: number }[] = [];
  let total = 0;
  for (const l of d.lines) {
    const m = menu.find((x) => x.id === l.menuItemId);
    if (!m || !m.isActive) return { ok: false, message: "Un article n'est plus disponible. Retirez-le de votre commande." };
    const price = Number(m.sellingPrice);
    total += price * l.quantity;
    lines.push({ menuItemId: m.id, name: m.name, quantity: l.quantity, unitPrice: price });
  }

  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // A tablet left alone must not flood the till.
  const [waiting] = await db.select({ n: sql<number>`count(*)::int` }).from(customerOrders)
    .where(and(eq(customerOrders.organizationId, org.id), eq(customerOrders.status, "PENDING")));
  if (waiting.n >= 30) return { ok: false, message: "Trop de commandes en attente. Merci de commander au comptoir." };

  const order = await db.transaction(async (tx) => {
    const [last] = await tx.select({ n: sql<number>`COALESCE(MAX(${customerOrders.number}), 0)::int` }).from(customerOrders)
      .where(and(eq(customerOrders.organizationId, org.id), gte(customerOrders.createdAt, dayStart)));
    const [row] = await tx.insert(customerOrders).values({
      organizationId: org.id, restaurantId: resto.id, number: last.n + 1, orderType: d.orderType,
      tableLabel: d.orderType === "SUR_PLACE" && d.tableLabel ? d.tableLabel : null, lines, total: String(Math.round(total * 100) / 100),
    }).returning();
    return row;
  });
  revalidatePath("/caisse");
  return { ok: true, number: order.number };
}

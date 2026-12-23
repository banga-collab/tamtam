"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs } from "@/db/schema";
import { StockError } from "@/domain/stock";
import { displayUnit, loadProduct } from "@/domain/stock-ops";
import { transferStock } from "@/domain/stock-places";
import { getContext } from "@/server/context";

const Move = z.object({
  productId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
  /** In the unit shown on screen: kg, L or pieces. */
  quantity: z.number().finite().positive().max(1_000_000),
});

/** One product goes from one place to another. The total stock does not change. */
export async function quickMove(input: unknown): Promise<{ ok: boolean; message: string }> {
  const { db, org, resto, user } = await getContext("stock");
  const p = Move.safeParse(input);
  if (!p.success) return { ok: false, message: "Choisissez le produit, les deux lieux et une quantité." };
  try {
    const prod = await loadProduct(db, org.id, p.data.productId);
    const du = displayUnit(prod.unit);
    const [m] = await transferStock(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      productId: prod.id, fromLocationId: p.data.from, toLocationId: p.data.to, quantity: p.data.quantity * du.factor,
    });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "stock.transfer", entityType: "stock_movement", entityId: m.id, data: p.data });
    for (const path of ["/deplacer", "/produits", `/produits/${prod.id}`, "/mouvements", "/scanner"]) revalidatePath(path);
    return { ok: true, message: "Déplacé. Le stock des deux lieux est à jour." };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

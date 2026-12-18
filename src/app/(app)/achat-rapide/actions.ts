"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs } from "@/db/schema";
import { StockError } from "@/domain/stock";
import { directPurchase } from "@/domain/stock-plus";
import { getContext } from "@/server/context";
import type { FormState } from "@/server/form";

const number = z.preprocess((v) => (typeof v === "string" ? Number(v.replace(/[\s\u202f\u00a0]/g, "").replace(",", ".")) : v), z.number({ message: "Nombre invalide" }).finite());
const Schema = z.object({
  supplierId: z.string().uuid().optional().or(z.literal("")),
  paymentMethod: z.enum(["CASH", "CARD", "TRANSFER", "CHEQUE"]),
  lines: z.array(z.object({
    productId: z.string().uuid(),
    /** In stock units (g, ml, pc) — the screen converts from kg / L. */
    quantity: number.refine((v) => v > 0, "Quantité manquante"),
    total: number.refine((v) => v >= 0, "Prix manquant"),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  })).min(1, "Ajoutez au moins un produit"),
});

/** Achat rapide : `payload` is the JSON built by the screen. */
export async function savePurchase(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("purchases");
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("payload") ?? "")); } catch { return { ok: false, message: "Achat illisible. Recommencez." }; }
  const p = Schema.safeParse(raw);
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message === "Nombre invalide" ? "Remplissez la quantité et le prix de chaque produit." : p.error.issues[0]?.message ?? "Achat invalide." };
  try {
    const receipt = await directPurchase(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      supplierId: p.data.supplierId || undefined, paymentMethod: p.data.paymentMethod,
      lines: p.data.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, total: l.total, expiryDate: l.expiryDate || undefined })),
    });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "purchase.direct", entityType: "goods_receipt", entityId: receipt.id, data: { total: receipt.paidAmount, lines: p.data.lines.length } });
    for (const path of ["/achat-rapide", "/produits", "/mouvements", "/a-utiliser", "/prix", "/commandes", "/"]) revalidatePath(path);
    return { ok: true, message: `Achat de ${Number(receipt.paidAmount).toFixed(2).replace(".", ",")} MAD enregistré. Le stock est à jour.` };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

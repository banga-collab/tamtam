"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, productBarcodes } from "@/db/schema";
import { applyScans, saveBarcode } from "@/domain/barcodes";
import { StockError } from "@/domain/stock";
import { getContext } from "@/server/context";

type Result<T = undefined> = { ok: true; message: string; data?: T } | { ok: false; message: string };

const refresh = () => { for (const p of ["/scanner", "/produits", "/mouvements", "/"]) revalidatePath(p); };

const NewCode = z.object({
  code: z.string().min(1).max(64),
  productId: z.string().uuid(),
  unitsPerScan: z.number().finite().positive().max(1_000_000),
  label: z.string().max(60),
});

export async function addBarcode(input: unknown): Promise<Result<{ id: string; code: string; productId: string; unitsPerScan: number; label: string }>> {
  const { db, org, user } = await getContext("stock");
  const p = NewCode.safeParse(input);
  if (!p.success) return { ok: false, message: "Vérifiez le produit et la quantité." };
  try {
    const b = await saveBarcode(db, org.id, p.data);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "barcode.create", entityType: "product_barcode", entityId: b.id, data: p.data });
    refresh();
    return { ok: true, message: "Code enregistré.", data: { id: b.id, code: b.code, productId: b.productId, unitsPerScan: Number(b.unitsPerScan), label: b.label } };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

export async function removeBarcode(id: string): Promise<Result> {
  const { db, org, user } = await getContext("stock");
  const gone = await db.delete(productBarcodes).where(and(eq(productBarcodes.id, id), eq(productBarcodes.organizationId, org.id))).returning();
  if (gone.length === 0) return { ok: false, message: "Code introuvable." };
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "barcode.delete", entityType: "product_barcode", entityId: id, data: { code: gone[0].code } });
  refresh();
  return { ok: true, message: "Code retiré." };
}

const Apply = z.object({
  mode: z.enum(["IN", "OUT"]),
  lines: z.array(z.object({ productId: z.string().uuid(), units: z.number().finite().positive() })).min(1).max(500),
});

export async function saveScans(input: unknown): Promise<Result> {
  const { db, org, resto, user } = await getContext("stock");
  const p = Apply.safeParse(input);
  if (!p.success) return { ok: false, message: "Rien à enregistrer : scannez au moins un article." };
  try {
    await applyScans(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, p.data.mode, p.data.lines);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: p.data.mode === "IN" ? "scan.in" : "scan.out", entityType: "stock_movement", data: p.data });
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
  refresh();
  return { ok: true, message: p.data.mode === "IN" ? "Entrée enregistrée. Le stock est à jour." : "Sortie enregistrée. Le stock est à jour." };
}

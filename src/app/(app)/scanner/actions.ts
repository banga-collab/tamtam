"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, productBarcodes } from "@/db/schema";
import { applyScans, saveBarcode } from "@/domain/barcodes";
import { StockError } from "@/domain/stock";
import { cancelMany, removeStock } from "@/domain/stock-ops";
import { quickCount } from "@/domain/stock-plus";
import { transferMany } from "@/domain/stock-places";
import { getContext } from "@/server/context";

type Result<T = undefined> = { ok: true; message: string; data?: T } | { ok: false; message: string };

const refresh = () => { for (const p of ["/scanner", "/deplacer", "/produits", "/mouvements", "/pertes", "/ecarts", "/"]) revalidatePath(p); };

/** Read the stock again (the till or another tablet may have changed it). Called at each scan; harmless when it fails. */
export async function freshStock() {
  await getContext("stock");
  revalidatePath("/scanner");
}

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
  placeId: z.string().uuid().optional(),
  lines: z.array(z.object({ productId: z.string().uuid(), units: z.number().finite().positive() })).min(1).max(500),
});

/** `data` holds the movements written: the screen offers to cancel them. */
export async function saveScans(input: unknown): Promise<Result<string[]>> {
  const { db, org, resto, user } = await getContext("stock");
  const p = Apply.safeParse(input);
  if (!p.success) return { ok: false, message: "Rien à enregistrer : scannez au moins un article." };
  let ids: string[];
  try {
    const moves = await applyScans(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, p.data.mode, p.data.lines, p.data.placeId);
    ids = moves.map((m) => m.id);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: p.data.mode === "IN" ? "scan.in" : "scan.out", entityType: "stock_movement", data: p.data });
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
  refresh();
  return { ok: true, message: p.data.mode === "IN" ? "Entrée enregistrée. Le stock est à jour." : "Sortie enregistrée. Le stock est à jour.", data: ids };
}

const Throw = z.object({
  productId: z.string().uuid(), placeId: z.string().uuid(), units: z.number().finite().positive(),
  reason: z.enum(["EXPIRED", "SPOILED", "BROKEN", "OTHER"]),
});

/** « Jeter »: a loss, counted in « Pertes » with its reason, not as used in the kitchen. */
export async function throwAway(input: unknown): Promise<Result<string[]>> {
  const { db, org, resto, user } = await getContext("stock");
  const p = Throw.safeParse(input);
  if (!p.success) return { ok: false, message: "Vérifiez la quantité et la raison." };
  try {
    // The loss record and its stock movement are written together, or not at all.
    const m = await db.transaction((tx) => removeStock(tx as unknown as typeof db, { organizationId: org.id, restaurantId: resto.id, userId: user.id },
      { productId: p.data.productId, placeId: p.data.placeId, quantity: p.data.units, reason: p.data.reason }));
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "scan.loss", entityType: "stock_movement", entityId: m.id, data: p.data });
    refresh();
    return { ok: true, message: "Perte enregistrée.", data: [m.id] };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

const Fix = z.object({ productId: z.string().uuid(), placeId: z.string().uuid(), units: z.number().finite().min(0).max(1_000_000_000) });

/** « Corriger »: what is really in this department. Saved as a small inventory, so the difference shows in « Écarts ». */
export async function fixCount(input: unknown): Promise<Result> {
  const { db, org, resto, user } = await getContext("stock");
  const p = Fix.safeParse(input);
  if (!p.success) return { ok: false, message: "Tapez la quantité comptée." };
  try {
    const r = await quickCount(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, [{ productId: p.data.productId, counted: p.data.units }], p.data.placeId);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "scan.count", entityType: "inventory_count", entityId: r.countId, data: p.data });
    refresh();
    return { ok: true, message: r.adjusted === 0 ? "Le compte était juste." : "Compte corrigé." };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

/** « Annuler »: writes the opposite movements. The history keeps both. */
export async function undoScan(movementIds: string[]): Promise<Result> {
  const { db, org, resto, user } = await getContext("stock");
  if (!z.array(z.string().uuid()).min(1).max(500).safeParse(movementIds).success) return { ok: false, message: "Mouvement introuvable." };
  try {
    await cancelMany(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, movementIds);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "scan.undo", entityType: "stock_movement", entityId: movementIds[0], data: { cancelled: movementIds } });
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
  refresh();
  return { ok: true, message: "Annulé. Le stock est revenu comme avant." };
}

const Move = z.object({
  from: z.string().uuid(),
  to: z.string().uuid(),
  lines: z.array(z.object({ productId: z.string().uuid(), units: z.number().finite().positive() })).min(1).max(500),
});

/** Scanned products go from one place to another. The total stock does not change. */
export async function moveScans(input: unknown): Promise<Result<string[]>> {
  const { db, org, resto, user } = await getContext("stock");
  const p = Move.safeParse(input);
  if (!p.success) return { ok: false, message: "Choisissez le département de départ, celui d'arrivée, puis scannez au moins un article." };
  if (p.data.from === p.data.to) return { ok: false, message: "Le départ et l'arrivée sont le même département. Choisissez-en deux différents." };
  try {
    const ids = await transferMany(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, {
      fromLocationId: p.data.from, toLocationId: p.data.to, notes: "Déplacement par scan",
      lines: p.data.lines.map((l) => ({ productId: l.productId, quantity: l.units })),
    });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "scan.move", entityType: "stock_movement", data: p.data });
    refresh();
    return { ok: true, message: ids.length === 1 ? "1 article déplacé. Le stock est à jour." : `${ids.length} articles déplacés. Le stock est à jour.`, data: ids };
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
}

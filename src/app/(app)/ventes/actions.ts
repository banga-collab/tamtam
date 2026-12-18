"use server";

import { and, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auditLogs, menuItems } from "@/db/schema";
import { cancelSale, loadBook, recordSale, type SaleLine } from "@/domain/operations";
import { fold, parseSalesText } from "@/domain/sales-import";
import { StockError } from "@/domain/stock";
import { getContext } from "@/server/context";
import { refused, type FormState } from "@/server/form";

const refresh = () => {
  for (const p of ["/ventes", "/", "/produits", "/mouvements", "/rapports"]) revalidatePath(p);
};
const toNum = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", ".");
  return s === "" ? 0 : Number(s);
};
/** Noon of the chosen day for past dates; the current time for today. */
function saleMoment(date: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const now = new Date();
  const d = new Date(`${date}T12:00:00`);
  if (Number.isNaN(d.getTime()) || d.getTime() > now.getTime() + 864e5) return null;
  return d.toDateString() === now.toDateString() ? now : d;
}

/** Saisie des ventes : champs q_<menuItemId>. */
export async function enterSales(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("sales");
  const soldAt = saleMoment(String(form.get("date") ?? ""));
  if (!soldAt) return refused(null, "Date invalide (pas de vente dans le futur).");
  const menu = await db.select().from(menuItems).where(and(eq(menuItems.organizationId, org.id), eq(menuItems.isActive, true)));
  const lines: SaleLine[] = [];
  for (const m of menu) {
    const q = toNum(form.get(`q_${m.id}`));
    if (!Number.isFinite(q) || q < 0) return refused(null, `Quantité invalide pour « ${m.name} ».`);
    if (q > 0) lines.push({ menuItemId: m.id, quantity: q });
  }
  if (lines.length === 0) return refused(null, "Indiquez au moins une quantité vendue.");
  try {
    const { sale } = await recordSale(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, { lines, soldAt, reference: "Vente saisie" });
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "sale.create", entityType: "sale", entityId: sale!.id, data: { lines } });
  } catch (e) {
    if (e instanceof StockError) return refused(null, e.message);
    throw e;
  }
  refresh();
  redirect(`/ventes?d=${String(form.get("date"))}`);
}

export async function undoSale(saleId: string): Promise<FormState> {
  const { db, org, resto, user } = await getContext("sales");
  try {
    await cancelSale(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id }, saleId);
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "sale.cancel", entityType: "sale", entityId: saleId });
  } catch (e) {
    if (e instanceof StockError) return { ok: false, message: e.message };
    throw e;
  }
  refresh();
  return { ok: true, message: "Vente annulée. Les ingrédients sont revenus en stock." };
}

/**
 * Import d'un journal de ventes (texte collé ou fichier).
 * Nothing is saved unless every line is readable and every article is known:
 * a half-imported day would make stock wrong without anyone noticing.
 * The same file imported twice is counted once.
 */
export async function importSales(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, resto, user } = await getContext("sales");
  const file = form.get("file");
  let text = String(form.get("text") ?? "");
  if (file instanceof File && file.size > 0) {
    if (file.size > 2_000_000) return refused(null, "Fichier trop gros (2 Mo maximum).");
    text = await file.text();
  }
  if (!text.trim()) return refused(form, "Collez les ventes ou choisissez un fichier.");
  const parsed = parseSalesText(text);
  const menu = await db.select().from(menuItems).where(eq(menuItems.organizationId, org.id));
  const byName = new Map(menu.map((m) => [fold(m.name), m]));
  const problems = parsed.errors.map((e) => `Ligne ${e.line} : ${e.message}`);
  const unknown = [...new Set(parsed.lines.filter((l) => !byName.has(fold(l.name))).map((l) => l.name))];
  for (const u of unknown) problems.push(`Article inconnu : « ${u} »`);
  if (parsed.lines.length === 0 && problems.length === 0) problems.push("Aucune ligne de vente trouvée.");
  if (problems.length) {
    return { ok: false, message: `Rien n'a été importé. ${problems.slice(0, 8).join(" · ")}${problems.length > 8 ? ` · et ${problems.length - 8} autres` : ""}`, values: { text } };
  }

  const digest = createHash("sha256").update(text.trim()).digest("hex").slice(0, 16);
  const days = new Map<string, SaleLine[]>();
  for (const l of parsed.lines) {
    const arr = days.get(l.date) ?? [];
    arr.push({ menuItemId: byName.get(fold(l.name))!.id, quantity: l.quantity, unitPrice: l.unitPrice });
    days.set(l.date, arr);
  }
  const book = await loadBook(db, org.id);
  let imported = 0, skipped = 0;
  for (const [date, lines] of days) {
    const r = await recordSale(db, { organizationId: org.id, restaurantId: resto.id, userId: user.id },
      { lines, soldAt: new Date(`${date}T12:00:00`), source: "CSV", externalId: `${digest}:${date}`, reference: `Import ventes ${date}` }, book);
    if (r.duplicate) skipped++; else imported++;
  }
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "sale.import", entityType: "sale", data: { digest, days: days.size, lines: parsed.lines.length, imported, skipped } });
  refresh();
  if (imported === 0) return { ok: false, message: "Ce fichier a déjà été importé. Rien n'a été ajouté." };
  return { ok: true, message: `${parsed.lines.length} lignes importées sur ${imported} jour(s)${skipped ? ` (${skipped} déjà importé(s), ignoré(s))` : ""}. Le stock est à jour.` };
}

import "server-only";
import { asc, eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { menuItems, recipes } from "@/db/schema";
import { loadBook, menuItemCost } from "@/domain/operations";
import { costPerPortion, grossMarginPercent } from "@/domain/recipes";

export interface MenuRow {
  recipeId: string;
  menuItemId: string | null;
  name: string;
  category: string;
  price: number;
  /** Cost of one portion; null when the recipe has no ingredients yet. */
  cost: number | null;
  margin: number | null;
  isSub: boolean;
  isActive: boolean;
  lines: number;
  description: string | null;
  photoAt: Date | null;
}

/** Every dish and preparation with its current cost and margin. */
export async function listMenu(db: Database, orgId: string): Promise<MenuRow[]> {
  const b = await loadBook(db, orgId);
  const recs = await db.select().from(recipes).where(eq(recipes.organizationId, orgId)).orderBy(asc(recipes.name));
  const items = await db.select().from(menuItems).where(eq(menuItems.organizationId, orgId));
  return recs.map((r) => {
    const mi = items.find((m) => m.id === r.menuItemId);
    const def = b.book.get(r.id);
    const lines = def?.lines.length ?? 0;
    let cost: number | null = null;
    if (lines > 0) {
      try {
        cost = mi ? menuItemCost(b, mi.id) : costPerPortion(b.book, r.id, b.unitCosts);
      } catch {
        cost = null;
      }
    }
    const price = mi ? Number(mi.sellingPrice) : 0;
    return {
      description: mi?.description ?? null,
      photoAt: mi?.photoAt ?? null,
      recipeId: r.id, menuItemId: mi?.id ?? null, name: r.name, category: mi?.menuCategory ?? "Préparations", price, cost,
      margin: mi && cost !== null && price > 0 ? grossMarginPercent(price, cost) : null, isSub: r.isSubRecipe || !mi, isActive: mi?.isActive ?? true, lines,
    };
  });
}

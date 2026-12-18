import { round4 } from "./units";

/**
 * Recipe engine — pure functions, no DB access, fully testable.
 * A recipe version yields `yieldQuantity` portions. Lines reference either a
 * stock product (quantity in its stock unit) or a sub-recipe (quantity in
 * portions of that sub-recipe). Waste percentages inflate gross usage.
 */

export interface RecipeLine {
  productId?: string;
  subRecipeId?: string;
  quantity: number;
  wastePercent?: number;
}

export interface RecipeVersionDef {
  recipeId: string;
  yieldQuantity: number;
  wastePercent?: number;
  lines: RecipeLine[];
  /**
   * Set when this preparation is kept in stock: one full recipe (its yield)
   * makes `quantity` stock units of `productId`. A dish that uses the
   * preparation then takes it from that stock instead of the raw ingredients.
   */
  output?: { productId: string; quantity: number };
}

export type RecipeBook = Map<string, RecipeVersionDef>; // recipeId → current version

export class RecipeError extends Error {}

/** Ingredient consumption for `portions` portions of a recipe, in stock units. */
export function expandRecipe(
  book: RecipeBook,
  recipeId: string,
  portions: number,
  acc: Map<string, number> = new Map(),
  path: string[] = [],
  /** Return false to ignore the stock of a preparation and go down to its raw ingredients. */
  takeFromStock: (productId: string) => boolean = () => true,
): Map<string, number> {
  if (path.includes(recipeId)) {
    throw new RecipeError(`Boucle de sous-recettes détectée : ${[...path, recipeId].join(" → ")}`);
  }
  const version = book.get(recipeId);
  if (!version) throw new RecipeError(`Recette introuvable : ${recipeId}`);
  if (!(version.yieldQuantity > 0)) throw new RecipeError("Le rendement doit être positif");

  const batches = portions / version.yieldQuantity;
  const recipeWaste = 1 + (version.wastePercent ?? 0) / 100;

  for (const line of version.lines) {
    const gross = line.quantity * batches * recipeWaste * (1 + (line.wastePercent ?? 0) / 100);
    if (line.productId) {
      acc.set(line.productId, round4((acc.get(line.productId) ?? 0) + gross));
    } else if (line.subRecipeId) {
      const sub = book.get(line.subRecipeId);
      if (sub?.output && sub.yieldQuantity > 0 && takeFromStock(sub.output.productId)) {
        const q = (gross / sub.yieldQuantity) * sub.output.quantity;
        acc.set(sub.output.productId, round4((acc.get(sub.output.productId) ?? 0) + q));
      } else {
        expandRecipe(book, line.subRecipeId, gross, acc, [...path, recipeId], takeFromStock);
      }
    } else {
      throw new RecipeError("Ligne de recette sans produit ni sous-recette");
    }
  }
  return acc;
}

/** Cost of one portion, given each product's cost per stock unit. */
export function costPerPortion(
  book: RecipeBook,
  recipeId: string,
  unitCosts: Map<string, number>,
): number {
  let total = 0;
  // A stocked preparation is costed at its own stock cost once some has been produced.
  for (const [productId, q] of expandRecipe(book, recipeId, 1, new Map(), [], (id) => (unitCosts.get(id) ?? 0) > 0)) {
    total += q * (unitCosts.get(productId) ?? 0);
  }
  return round4(total);
}

export function grossMarginPercent(sellingPrice: number, cost: number): number {
  if (!(sellingPrice > 0)) return 0;
  return round4(((sellingPrice - cost) / sellingPrice) * 100);
}

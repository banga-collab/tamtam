import { describe, expect, it } from "vitest";
import { convert, purchasePriceToStockCost, purchaseToStock, UnitConversionError } from "../units";
import { costPerPortion, expandRecipe, grossMarginPercent, RecipeError, type RecipeBook } from "../recipes";

const g = { code: "g", dimension: "MASS" as const, factorToBase: 1 };
const kg = { code: "kg", dimension: "MASS" as const, factorToBase: 1000 };
const ml = { code: "ml", dimension: "VOLUME" as const, factorToBase: 1 };
const L = { code: "L", dimension: "VOLUME" as const, factorToBase: 1000 };

describe("unit conversions", () => {
  it("5 cartons × 12 bottles × 1 L = 60 L (= 60 000 ml)", () => {
    expect(purchaseToStock(5, 12)).toBe(60);
    expect(convert(purchaseToStock(5, 12), L, ml)).toBe(60_000);
  });
  it("converts within a dimension", () => {
    expect(convert(2.5, kg, g)).toBe(2500);
    expect(convert(120, ml, L)).toBe(0.12);
  });
  it("refuses to mix dimensions", () => {
    expect(() => convert(1, kg, L)).toThrow(UnitConversionError);
  });
  it("derives cost per stock unit from purchase price", () => {
    expect(purchasePriceToStockCost(132, 12_000)).toBe(0.011); // 132 MAD / 12 L carton → per ml
  });
});

describe("recipe engine", () => {
  const book: RecipeBook = new Map([
    ["cafe", { recipeId: "cafe", yieldQuantity: 1, lines: [
      { productId: "coffee", quantity: 10 },
      { productId: "milk", quantity: 120 },
      { productId: "sugar", quantity: 5 },
      { productId: "cup", quantity: 1 },
    ] }],
    ["sauce", { recipeId: "sauce", yieldQuantity: 20, lines: [{ productId: "mayo", quantity: 800 }] }],
    ["sandwich", { recipeId: "sandwich", yieldQuantity: 1, lines: [
      { productId: "chicken", quantity: 100, wastePercent: 10 },
      { subRecipeId: "sauce", quantity: 1 },
    ] }],
  ]);

  it("40 cafés au lait → 400 g coffee, 4.8 L milk, 200 g sugar, 40 cups", () => {
    const c = expandRecipe(book, "cafe", 40);
    expect(c.get("coffee")).toBe(400);
    expect(c.get("milk")).toBe(4800);
    expect(c.get("sugar")).toBe(200);
    expect(c.get("cup")).toBe(40);
  });
  it("applies line waste and expands sub-recipes by yield", () => {
    const c = expandRecipe(book, "sandwich", 10);
    expect(c.get("chicken")).toBe(1100); // 10 × 100 g × 1.10
    expect(c.get("mayo")).toBe(400); // 10 portions of a 20-portion batch of 800 g
  });
  it("computes portion cost and margin", () => {
    const cost = costPerPortion(book, "cafe", new Map([["coffee", 0.18], ["milk", 0.011], ["sugar", 0.009], ["cup", 0.45]]));
    expect(cost).toBe(3.615);
    expect(grossMarginPercent(15, cost)).toBe(75.9);
  });
  it("detects sub-recipe loops", () => {
    const loop: RecipeBook = new Map([
      ["a", { recipeId: "a", yieldQuantity: 1, lines: [{ subRecipeId: "b", quantity: 1 }] }],
      ["b", { recipeId: "b", yieldQuantity: 1, lines: [{ subRecipeId: "a", quantity: 1 }] }],
    ]);
    expect(() => expandRecipe(loop, "a", 1)).toThrow(RecipeError);
  });
});

import { fold, parseSalesText } from "../sales-import";

describe("import du journal des ventes", () => {
  it("lit les deux formats de date, les virgules décimales et ignore l'en-tête", () => {
    const r = parseSalesText("date;article;quantité;prix\n18/12/2026;Café au lait;3;15,00\n2026-12-18;Msemen;2\n");
    expect(r.errors).toEqual([]);
    expect(r.lines).toEqual([
      { line: 2, date: "2026-12-18", name: "Café au lait", quantity: 3, unitPrice: 15 },
      { line: 3, date: "2026-12-18", name: "Msemen", quantity: 2, unitPrice: undefined },
    ]);
  });
  it("signale les lignes illisibles sans bloquer les autres", () => {
    const r = parseSalesText("18/12/2026;Thé;2\n31/02/2026;Thé;1\n18/12/2026;Thé;zéro\n");
    expect(r.lines).toHaveLength(1);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3]);
  });
  it("compare les noms sans accents ni majuscules", () => {
    expect(fold("  Café  au LAIT ")).toBe(fold("cafe au lait"));
  });
});

import { PGlite } from "@electric-sql/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "@/db/client";
import * as s from "@/db/schema";
import { loadBook, menuItemCost, recordSale } from "../operations";
import { StockError } from "../stock";
import { expiringLots, gapReport, orderSuggestions, priceChanges } from "../stock-insights";
import { loadProduct, receiveStock, type Actor } from "../stock-ops";
import { cancelProduction, directPurchase, keepPreparationInStock, MARKET_SUPPLIER, produce, quickCount } from "../stock-plus";

let db: Database;
let actor: Actor;
let tomato: string; // g, bought by 10 kg crate
let oil: string; // ml
let sauceRecipe: string;
let pasta: string; // menu item using 150 g of sauce

const stock = async (id: string) => (await loadProduct(db, actor.organizationId, id)).quantity;
const avg = async (id: string) => Number((await loadProduct(db, actor.organizationId, id)).avgCost);

beforeAll(async () => {
  db = createDb(new PGlite());
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const [org] = await db.insert(s.organizations).values({ name: "Test" }).returning();
  const [resto] = await db.insert(s.restaurants).values({ organizationId: org.id, name: "R" }).returning();
  const [loc] = await db.insert(s.locations).values({ organizationId: org.id, restaurantId: resto.id, name: "Réserve" }).returning();
  const [cat] = await db.insert(s.categories).values({ organizationId: org.id, key: "X", name: "X" }).returning();
  const [g] = await db.insert(s.units).values({ code: "g", name: "g", dimension: "MASS", factorToBase: "1" }).returning();
  const [ml] = await db.insert(s.units).values({ code: "ml", name: "ml", dimension: "VOLUME", factorToBase: "1" }).returning();
  const base = { organizationId: org.id, categoryId: cat.id, defaultLocationId: loc.id, trackingMethod: "RECIPE_INGREDIENT" as const };
  const [a] = await db.insert(s.products).values({ ...base, name: "Tomates", sku: "A", stockUnitId: g.id, purchaseUnitLabel: "Caisse 10 kg", conversionFactor: "10000", minStock: "2000" }).returning();
  const [b] = await db.insert(s.products).values({ ...base, name: "Huile", sku: "B", stockUnitId: ml.id, purchaseUnitLabel: "Bidon 5 L", conversionFactor: "5000" }).returning();
  // Sauce: 1 recipe = 10 portions, from 2 kg tomatoes + 100 ml oil.
  const [r] = await db.insert(s.recipes).values({ organizationId: org.id, name: "Sauce tomate", isSubRecipe: true }).returning();
  const [v] = await db.insert(s.recipeVersions).values({ recipeId: r.id, version: 1, yieldQuantity: "10" }).returning();
  await db.update(s.recipes).set({ currentVersionId: v.id }).where(eq(s.recipes.id, r.id));
  await db.insert(s.recipeItems).values([{ recipeVersionId: v.id, productId: a.id, quantity: "2000" }, { recipeVersionId: v.id, productId: b.id, quantity: "100" }]);
  // Pasta: 1 portion of sauce.
  const [mi] = await db.insert(s.menuItems).values({ organizationId: org.id, name: "Pâtes", menuCategory: "Plats", sellingPrice: "40" }).returning();
  const [r2] = await db.insert(s.recipes).values({ organizationId: org.id, name: "Pâtes", menuItemId: mi.id }).returning();
  const [v2] = await db.insert(s.recipeVersions).values({ recipeId: r2.id, version: 1 }).returning();
  await db.update(s.recipes).set({ currentVersionId: v2.id }).where(eq(s.recipes.id, r2.id));
  await db.insert(s.recipeItems).values({ recipeVersionId: v2.id, subRecipeId: r.id, quantity: "1" });
  actor = { organizationId: org.id, restaurantId: resto.id };
  tomato = a.id; oil = b.id; sauceRecipe = r.id; pasta = mi.id;
});

describe("achat direct", () => {
  it("entre en stock au prix payé et se range sous « Marché » sans fournisseur", async () => {
    const receipt = await directPurchase(db, actor, { paymentMethod: "CASH", lines: [
      { productId: tomato, quantity: 5000, total: 30, expiryDate: "2030-01-10" },
      { productId: oil, quantity: 5000, total: 100 },
    ] });
    expect(await stock(tomato)).toBe(5000);
    expect(await avg(tomato)).toBeCloseTo(0.006, 4);
    expect(receipt.paymentMethod).toBe("CASH");
    expect(Number(receipt.paidAmount)).toBeCloseTo(130, 2);
    const [sup] = await db.select().from(s.suppliers).where(eq(s.suppliers.id, receipt.supplierId));
    expect(sup.name).toBe(MARKET_SUPPLIER);
    // A second purchase reuses the same "Marché" supplier.
    const again = await directPurchase(db, actor, { paymentMethod: "CASH", lines: [{ productId: oil, quantity: 1000, total: 20 }] });
    expect(again.supplierId).toBe(receipt.supplierId);
  });

  it("refuse un achat vide ou un prix invalide", async () => {
    await expect(directPurchase(db, actor, { paymentMethod: "CASH", lines: [] })).rejects.toThrow(StockError);
    await expect(directPurchase(db, actor, { paymentMethod: "CASH", lines: [{ productId: oil, quantity: 10, total: -1 }] })).rejects.toThrow(StockError);
  });
});

describe("préparations", () => {
  it("sans stock de préparation, le plat consomme les ingrédients bruts", async () => {
    await recordSale(db, actor, { lines: [{ menuItemId: pasta, quantity: 1 }] });
    expect(await stock(tomato)).toBe(4800);
    expect(await stock(oil)).toBe(5990);
  });

  it("préparer sort les ingrédients et entre la préparation à leur prix", async () => {
    const sauce = await keepPreparationInStock(db, actor, { recipeId: sauceRecipe, unit: "g", batchQuantity: 1500, shelfLifeDays: 3 });
    // Half a recipe: 750 g of sauce from 1 kg tomatoes + 50 ml oil.
    const r = await produce(db, actor, { recipeId: sauceRecipe, quantity: 750 });
    expect(await stock(tomato)).toBe(3800);
    expect(await stock(oil)).toBe(5940);
    expect(await stock(sauce)).toBe(750);
    expect(r.cost).toBeCloseTo(1000 * 0.006 + 50 * 0.02, 3);
    expect(await avg(sauce)).toBeCloseTo(r.cost / 750, 4);
    expect(r.expiryDate).not.toBeNull();

    // A dish now takes the sauce from its stock (1 portion = 150 g), not the tomatoes.
    await recordSale(db, actor, { lines: [{ menuItemId: pasta, quantity: 2 }] });
    expect(await stock(sauce)).toBe(450);
    expect(await stock(tomato)).toBe(3800);
    const b = await loadBook(db, actor.organizationId);
    expect(menuItemCost(b, pasta)).toBeCloseTo(150 * (r.cost / 750), 1);
  });

  it("refuse de préparer plus que les ingrédients disponibles, sans rien écrire", async () => {
    const before = await stock(tomato);
    await expect(produce(db, actor, { recipeId: sauceRecipe, quantity: 15_000 })).rejects.toThrow(/Tomates/);
    expect(await stock(tomato)).toBe(before);
  });

  it("annuler une préparation remet tout en place, sauf si elle est déjà utilisée", async () => {
    const sauce = (await db.select().from(s.recipes).where(eq(s.recipes.id, sauceRecipe)))[0].outputProductId!;
    const t = await stock(tomato), q = await stock(sauce);
    const r = await produce(db, actor, { recipeId: sauceRecipe, quantity: 1500 });
    expect(await stock(tomato)).toBe(t - 2000);
    await cancelProduction(db, actor, r.batchId);
    expect(await stock(tomato)).toBe(t);
    expect(await stock(sauce)).toBe(q);
    await expect(cancelProduction(db, actor, r.batchId)).rejects.toThrow(StockError);
  });
});

describe("comptage rapide et écarts", () => {
  it("corrige seulement les produits comptés et alimente le rapport d'écarts", async () => {
    const t = await stock(tomato), o = await stock(oil);
    const r = await quickCount(db, actor, [{ productId: tomato, counted: t - 800 }]);
    expect(r.adjusted).toBe(1);
    expect(await stock(tomato)).toBe(t - 800);
    expect(await stock(oil)).toBe(o);

    const now = new Date();
    const g = await gapReport(db, actor.organizationId, new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getTime() + 60_000));
    const row = g.rows.find((x) => x.productId === tomato)!;
    expect(row.gapQty).toBe(-800);
    expect(row.gapValue).toBeCloseTo(-800 * 0.006, 3);
    expect(row.monthsShort).toBe(1);
    // 200 g sold raw + 1 000 g prepared = 1 200 g officially used.
    expect(row.usedQty).toBe(1200);
    expect(row.gapPct).toBeCloseTo(-66.67, 1);
    expect(g.missing).toBeCloseTo(4.8, 2);
    expect(g.productsCounted).toBe(1);
    expect(g.rows.some((x) => x.productId === oil)).toBe(false);
  });

  it("refuse un comptage vide ou négatif", async () => {
    await expect(quickCount(db, actor, [])).rejects.toThrow(StockError);
    await expect(quickCount(db, actor, [{ productId: oil, counted: -1 }])).rejects.toThrow(StockError);
  });
});

describe("à commander, à utiliser en premier, prix", () => {
  it("propose de commander ce qui sera épuisé avant la livraison, en colis entiers", async () => {
    // 1 200 g used over 14 days → ~86 g a day; 3 000 g left → plenty: only the minimum matters.
    let list = await orderSuggestions(db, actor.organizationId);
    expect(list.some((x) => x.productId === tomato)).toBe(false);
    await quickCount(db, actor, [{ productId: tomato, counted: 1500 }]);
    list = await orderSuggestions(db, actor.organizationId);
    const t = list.find((x) => x.productId === tomato)!;
    expect(t.reason).toBe("low");
    expect(t.packs).toBe(1); // target = 2 × minimum = 4 kg → 2,5 kg missing → 1 crate of 10 kg
    // A preparation is never "to order".
    expect(list.some((x) => x.name === "Sauce tomate")).toBe(false);
  });

  it("liste les lots encore en rayon, le plus urgent d'abord", async () => {
    // 1 500 g of tomatoes left; the only dated lot (5 kg) is the newest → all of it is that lot.
    const lots = await expiringLots(db, actor.organizationId, new Date(2030, 0, 8));
    const t = lots.find((l) => l.productId === tomato)!;
    expect(t.remaining).toBe(1500);
    expect(t.daysLeft).toBe(2);
    await quickCount(db, actor, [{ productId: tomato, counted: 0 }]);
    expect((await expiringLots(db, actor.organizationId)).some((l) => l.productId === tomato)).toBe(false);
  });

  it("signale un prix d'achat qui monte et les plats touchés", async () => {
    expect(await priceChanges(db, actor.organizationId)).toHaveLength(0);
    await directPurchase(db, actor, { paymentMethod: "CASH", lines: [{ productId: tomato, quantity: 10_000, total: 90 }] });
    const [c] = await priceChanges(db, actor.organizationId);
    expect(c.productId).toBe(tomato);
    expect(c.changePct).toBeCloseTo(50, 1);
    // One portion of pasta holds 200 g of tomatoes through the sauce: +0,60 MAD.
    expect(c.dishes[0].name).toBe("Pâtes");
    expect(c.dishes[0].extraPerPortion).toBeCloseTo(0.6, 3);
  });
});

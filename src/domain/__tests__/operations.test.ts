import { PGlite } from "@electric-sql/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq, sql } from "drizzle-orm";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "@/db/client";
import * as s from "@/db/schema";
import { seedDemo } from "@/db/demo-seed";
import { approveCount, cancelSale, clearBusinessData, loadBook, menuItemCost, receiveDelivery, recordSale, startCount } from "../operations";
import { verifyPassword } from "../passwords";
import { StockError } from "../stock";
import { cancelMovement, loadProduct, receiveStock, removeStock, type Actor } from "../stock-ops";

let db: Database;
let actor: Actor;
let coffee: string; // g
let milk: string; // ml
let supplier: string;
let latte: string;
let noRecipe: string;

const stock = async (id: string) => (await loadProduct(db, actor.organizationId, id)).quantity;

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
  const [a] = await db.insert(s.products).values({ ...base, name: "Café", sku: "A", stockUnitId: g.id, purchaseUnitLabel: "Sac 1 kg", conversionFactor: "1000" }).returning();
  const [b] = await db.insert(s.products).values({ ...base, name: "Lait", sku: "B", stockUnitId: ml.id, purchaseUnitLabel: "Carton 12 L", conversionFactor: "12000" }).returning();
  const [sup] = await db.insert(s.suppliers).values({ organizationId: org.id, name: "Atlas" }).returning();
  const [mi] = await db.insert(s.menuItems).values({ organizationId: org.id, name: "Café au lait", menuCategory: "Boissons", sellingPrice: "15" }).returning();
  const [mi2] = await db.insert(s.menuItems).values({ organizationId: org.id, name: "Service", menuCategory: "Divers", sellingPrice: "5" }).returning();
  const [r] = await db.insert(s.recipes).values({ organizationId: org.id, name: "Café au lait", menuItemId: mi.id }).returning();
  const [v] = await db.insert(s.recipeVersions).values({ recipeId: r.id, version: 1 }).returning();
  await db.update(s.recipes).set({ currentVersionId: v.id }).where(eq(s.recipes.id, r.id));
  await db.insert(s.recipeItems).values([
    { recipeVersionId: v.id, productId: a.id, quantity: "10" },
    { recipeVersionId: v.id, productId: b.id, quantity: "120" },
  ]);
  actor = { organizationId: org.id, restaurantId: resto.id };
  coffee = a.id; milk = b.id; supplier = sup.id; latte = mi.id; noRecipe = mi2.id;
});

describe("livraisons", () => {
  it("une commande seule ne change pas le stock ; la réception validée le fait monter", async () => {
    const [po] = await db.insert(s.purchaseOrders).values({ ...actor, supplierId: supplier, number: "BC-1", status: "SUBMITTED" }).returning();
    const [i1] = await db.insert(s.purchaseOrderItems).values({ purchaseOrderId: po.id, productId: coffee, quantity: "5", unitPrice: "120" }).returning();
    const [i2] = await db.insert(s.purchaseOrderItems).values({ purchaseOrderId: po.id, productId: milk, quantity: "2", unitPrice: "132" }).returning();
    expect(await stock(coffee)).toBe(0);

    await receiveDelivery(db, actor, { supplierId: supplier, purchaseOrderId: po.id, lines: [
      { productId: coffee, packs: 5, pricePerPack: 120, purchaseOrderItemId: i1.id, orderedPacks: 5 },
      { productId: milk, packs: 1, pricePerPack: 132, purchaseOrderItemId: i2.id, orderedPacks: 2 },
    ] });
    expect(await stock(coffee)).toBe(5000);
    expect(await stock(milk)).toBe(12_000);
    expect((await db.select().from(s.purchaseOrders).where(eq(s.purchaseOrders.id, po.id)))[0].status).toBe("PARTIALLY_RECEIVED");

    await receiveDelivery(db, actor, { supplierId: supplier, purchaseOrderId: po.id, lines: [{ productId: milk, packs: 1, pricePerPack: 132, purchaseOrderItemId: i2.id }] });
    expect(await stock(milk)).toBe(24_000);
    expect((await db.select().from(s.purchaseOrders).where(eq(s.purchaseOrders.id, po.id)))[0].status).toBe("RECEIVED");
  });

  it("refuse une réception vide", async () => {
    await expect(receiveDelivery(db, actor, { supplierId: supplier, lines: [{ productId: coffee, packs: 0, pricePerPack: 1 }] })).rejects.toThrow(StockError);
  });
});

describe("ventes", () => {
  it("3 cafés au lait retirent 30 g de café et 360 ml de lait", async () => {
    const { sale } = await recordSale(db, actor, { lines: [{ menuItemId: latte, quantity: 3 }, { menuItemId: noRecipe, quantity: 1 }] });
    expect(Number(sale!.total)).toBe(50);
    expect(await stock(coffee)).toBe(4970);
    expect(await stock(milk)).toBe(23_640);
  });

  it("le coût d'un café au lait suit le prix d'achat", async () => {
    const b = await loadBook(db, actor.organizationId);
    expect(menuItemCost(b, latte)).toBe(round(10 * 0.12 + 120 * 0.011)); // 1,20 + 1,32
    expect(menuItemCost(b, noRecipe)).toBeNull();
  });

  it("le même ticket importé deux fois n'est compté qu'une fois", async () => {
    const a = await recordSale(db, actor, { lines: [{ menuItemId: latte, quantity: 1 }], source: "CSV", externalId: "T-1" });
    const again = await recordSale(db, actor, { lines: [{ menuItemId: latte, quantity: 1 }], source: "CSV", externalId: "T-1" });
    expect(a.duplicate).toBe(false);
    expect(again.duplicate).toBe(true);
    expect(await stock(coffee)).toBe(4960);
  });

  it("annuler une vente remet les ingrédients en stock, une seule fois", async () => {
    const { sale } = await recordSale(db, actor, { lines: [{ menuItemId: latte, quantity: 2 }] });
    expect(await stock(coffee)).toBe(4940);
    await cancelSale(db, actor, sale!.id);
    expect(await stock(coffee)).toBe(4960);
    await expect(cancelSale(db, actor, sale!.id)).rejects.toThrow("déjà annulée");
  });
});

describe("annuler une saisie", () => {
  it("annule une sortie saisie par erreur et supprime la perte associée", async () => {
    const m = await removeStock(db, actor, { productId: coffee, quantity: 100, reason: "SPOILED" });
    expect(await stock(coffee)).toBe(4860);
    await cancelMovement(db, actor, m.id);
    expect(await stock(coffee)).toBe(4960);
    expect(await db.select().from(s.wasteRecords)).toHaveLength(0);
    await expect(cancelMovement(db, actor, m.id)).rejects.toThrow("déjà été annulé");
  });

  it("refuse d'annuler une entrée dont le stock a déjà été utilisé", async () => {
    const [x] = await db.insert(s.products).values({ ...(await db.select().from(s.products).where(eq(s.products.id, coffee)))[0], id: undefined, name: "Sucre", sku: "C" }).returning();
    const m = await receiveStock(db, actor, { productId: x.id, packs: 1, pricePerPack: 10 });
    await removeStock(db, actor, { productId: x.id, quantity: 600, reason: "USED" });
    await expect(cancelMovement(db, actor, m.id)).rejects.toThrow("déjà été utilisée");
  });

  it("refuse d'annuler un mouvement de vente depuis l'historique", async () => {
    const [m] = await db.select().from(s.stockMovements).where(eq(s.stockMovements.type, "SALES_CONSUMPTION")).limit(1);
    await expect(cancelMovement(db, actor, m.id)).rejects.toThrow(StockError);
  });
});

describe("inventaire complet", () => {
  it("seuls les produits comptés sont corrigés, de l'écart exact", async () => {
    const count = await startCount(db, actor);
    const items = await db.select().from(s.inventoryCountItems).where(eq(s.inventoryCountItems.inventoryCountId, count.id));
    await db.update(s.inventoryCountItems).set({ countedQuantity: "4900" }).where(eq(s.inventoryCountItems.id, items.find((i) => i.productId === coffee)!.id));
    const r = await approveCount(db, actor, count.id);
    expect(r).toEqual({ adjusted: 1, counted: 1 });
    expect(await stock(coffee)).toBe(4900);
    expect(await stock(milk)).toBe(23_520); // not counted → untouched
    await expect(approveCount(db, actor, count.id)).rejects.toThrow("déjà terminé");
  });
});

describe("grand livre", () => {
  it("le stock affiché est toujours la somme des mouvements", async () => {
    const r = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM products p
      WHERE COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.product_id = p.id), 0)
         <> COALESCE((SELECT SUM(quantity) FROM stock_balances b WHERE b.product_id = p.id), 0)`);
    expect(r.rows[0].n).toBe(0);
  });
});

describe("démarrer avec ses vraies données", () => {
  it("efface l'activité de démonstration, garde le compte et les réglages", async () => {
    const fresh = createDb(new PGlite());
    await migrate(fresh, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    await seedDemo(fresh);
    const [org] = await fresh.select().from(s.organizations);
    const [owner] = await fresh.select().from(s.users).where(eq(s.users.email, "owner@demo.restaurantos.test"));
    expect(verifyPassword("demo1234", owner.passwordHash)).toBe(true);
    expect(verifyPassword("wrong", owner.passwordHash)).toBe(false);

    await clearBusinessData(fresh, org.id, owner.id);
    for (const t of [s.products, s.stockMovements, s.sales, s.expenses, s.employees, s.suppliers, s.menuItems]) {
      expect(await fresh.select().from(t)).toHaveLength(0);
    }
    expect(await fresh.select().from(s.users)).toHaveLength(1);
    expect((await fresh.select().from(s.categories)).length).toBeGreaterThan(0);
    expect((await fresh.select().from(s.organizations))[0].isDemo).toBe(false);
  });
});

function round(n: number) {
  return Math.round(n * 10000) / 10000;
}

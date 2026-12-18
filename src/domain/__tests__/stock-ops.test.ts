import { PGlite } from "@electric-sql/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq, sql } from "drizzle-orm";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "@/db/client";
import * as s from "@/db/schema";
import { StockError } from "../stock";
import { adjustToCount, displayUnit, loadProduct, receiveStock, removeStock, type Actor } from "../stock-ops";

let db: Database;
let actor: Actor;
let milk: string;
let cups: string;

beforeAll(async () => {
  db = createDb(new PGlite());
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const [org] = await db.insert(s.organizations).values({ name: "Test" }).returning();
  const [resto] = await db.insert(s.restaurants).values({ organizationId: org.id, name: "R" }).returning();
  const [loc] = await db.insert(s.locations).values({ organizationId: org.id, restaurantId: resto.id, name: "Réserve" }).returning();
  const [cat] = await db.insert(s.categories).values({ organizationId: org.id, key: "X", name: "X" }).returning();
  const [ml] = await db.insert(s.units).values({ code: "ml", name: "ml", dimension: "VOLUME", factorToBase: "1" }).returning();
  const [pc] = await db.insert(s.units).values({ code: "pc", name: "pc", dimension: "COUNT", factorToBase: "1" }).returning();
  const base = { organizationId: org.id, categoryId: cat.id, defaultLocationId: loc.id };
  const [a] = await db.insert(s.products).values({ ...base, name: "Lait", sku: "A", stockUnitId: ml.id, purchaseUnitLabel: "Carton 12 × 1 L", conversionFactor: "12000", trackingMethod: "RECIPE_INGREDIENT" }).returning();
  const [b] = await db.insert(s.products).values({ ...base, name: "Tasses", sku: "B", stockUnitId: pc.id, purchaseUnitLabel: "Carton 24", conversionFactor: "24", trackingMethod: "REUSABLE_ASSET" }).returning();
  actor = { organizationId: org.id, restaurantId: resto.id };
  milk = a.id;
  cups = b.id;
});

describe("stock operations", () => {
  it("5 cartons of 12 × 1 L at 132 MAD → +60 L at 0.011 MAD/ml", async () => {
    const m = await receiveStock(db, actor, { productId: milk, packs: 5, pricePerPack: 132 });
    expect(Number(m.quantity)).toBe(60_000);
    expect(Number(m.unitCost)).toBe(0.011);
    expect(Number(m.totalCost)).toBe(660);
    expect((await loadProduct(db, actor.organizationId, milk)).quantity).toBe(60_000);
  });

  it("waste writes a waste record with its financial loss", async () => {
    await removeStock(db, actor, { productId: milk, quantity: 1000, reason: "EXPIRED", notes: "Brique périmée" });
    const [w] = await db.select().from(s.wasteRecords).where(eq(s.wasteRecords.productId, milk));
    expect(Number(w.estimatedLoss)).toBe(11);
    expect((await loadProduct(db, actor.organizationId, milk)).quantity).toBe(59_000);
  });

  it("refuses to remove more than what is in stock", async () => {
    await expect(removeStock(db, actor, { productId: milk, quantity: 100_000, reason: "USED" })).rejects.toThrow(StockError);
    expect((await loadProduct(db, actor.organizationId, milk)).quantity).toBe(59_000);
  });

  it("reusable equipment: 100 cups, 2 broken, 1 lost → 97, count confirms", async () => {
    await receiveStock(db, actor, { productId: cups, packs: 100 / 24, pricePerPack: 480 });
    await removeStock(db, actor, { productId: cups, quantity: 2, reason: "BROKEN" });
    await removeStock(db, actor, { productId: cups, quantity: 1, reason: "LOST" });
    expect((await loadProduct(db, actor.organizationId, cups)).quantity).toBe(97);
    expect(await adjustToCount(db, actor, { productId: cups, countedQuantity: 97 })).toBeNull(); // no écart, no movement
  });

  it("count correction writes only the difference as an adjustment", async () => {
    const m = await adjustToCount(db, actor, { productId: cups, countedQuantity: 95, notes: "Comptage du soir" });
    expect(m?.type).toBe("INVENTORY_ADJUSTMENT");
    expect(Number(m?.quantity)).toBe(-2);
    expect((await loadProduct(db, actor.organizationId, cups)).quantity).toBe(95);
  });

  it("another organization cannot touch the product", async () => {
    const [other] = await db.insert(s.organizations).values({ name: "Autre" }).returning();
    await expect(receiveStock(db, { ...actor, organizationId: other.id }, { productId: milk, packs: 1, pricePerPack: 1 })).rejects.toThrow("Produit introuvable");
  });

  it("ledger and balances still agree", async () => {
    const r = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM products p
      WHERE COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.product_id = p.id), 0)
         <> COALESCE((SELECT SUM(quantity) FROM stock_balances b WHERE b.product_id = p.id), 0)`);
    expect(r.rows[0].n).toBe(0);
  });

  it("people type kg and L, not g and ml", () => {
    expect(displayUnit("g")).toEqual({ label: "kg", factor: 1000 });
    expect(displayUnit("ml")).toEqual({ label: "L", factor: 1000 });
    expect(displayUnit("pc").factor).toBe(1);
  });
});

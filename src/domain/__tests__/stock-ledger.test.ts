import { PGlite } from "@electric-sql/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq, sql } from "drizzle-orm";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "@/db/client";
import * as s from "@/db/schema";
import { seedDemo } from "@/db/demo-seed";
import { balanceQuantity, ledgerQuantity, postMovements, reverseMovement, StockError } from "../stock";

let db: Database;
let ctx: { org: string; resto: string; loc: string; product: string };

beforeAll(async () => {
  db = createDb(new PGlite()); // in-memory Postgres
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const [org] = await db.insert(s.organizations).values({ name: "Test" }).returning();
  const [resto] = await db.insert(s.restaurants).values({ organizationId: org.id, name: "R" }).returning();
  const [loc] = await db.insert(s.locations).values({ organizationId: org.id, restaurantId: resto.id, name: "Réserve" }).returning();
  const [cat] = await db.insert(s.categories).values({ organizationId: org.id, key: "RAW", name: "Raw" }).returning();
  const [unit] = await db.insert(s.units).values({ code: "ml", name: "ml", dimension: "VOLUME", factorToBase: "1" }).returning();
  const [p] = await db.insert(s.products).values({ organizationId: org.id, categoryId: cat.id, name: "Lait", sku: "T-1", stockUnitId: unit.id, purchaseUnitLabel: "Carton 12 × 1 L", conversionFactor: "12000", trackingMethod: "RECIPE_INGREDIENT" }).returning();
  ctx = { org: org.id, resto: resto.id, loc: loc.id, product: p.id };
});

const mv = (type: s.MovementTypeValue, quantity: number, unitCost?: number) => ({
  organizationId: ctx.org, restaurantId: ctx.resto, locationId: ctx.loc, productId: ctx.product, type, quantity, unitCost,
});

describe("stock ledger", () => {
  it("receipts increase stock and set weighted average cost", async () => {
    await postMovements(db, [mv("PURCHASE_RECEIPT", 12000, 0.01)]);
    await postMovements(db, [mv("PURCHASE_RECEIPT", 12000, 0.012)]);
    expect(await balanceQuantity(db, ctx.product)).toBe(24000);
    const [p] = await db.select().from(s.products).where(eq(s.products.id, ctx.product));
    expect(Number(p.avgCost)).toBe(0.011);
  });

  it("consumption is valued at average cost and decreases stock", async () => {
    const [m] = await postMovements(db, [mv("SALES_CONSUMPTION", -4800)]);
    expect(Number(m.unitCost)).toBe(0.011);
    expect(Number(m.totalCost)).toBe(-52.8);
    expect(await balanceQuantity(db, ctx.product)).toBe(19200);
  });

  it("rejects invalid movements and rolls back the whole batch", async () => {
    await expect(postMovements(db, [mv("WASTE", 100)])).rejects.toThrow(StockError);
    await expect(postMovements(db, [mv("PURCHASE_RECEIPT", 100)])).rejects.toThrow(StockError);
    await expect(postMovements(db, [mv("WASTE", -100), mv("WASTE", 0)])).rejects.toThrow(StockError);
    expect(await balanceQuantity(db, ctx.product)).toBe(19200); // first WASTE was rolled back
  });

  it("reversal appends a compensating movement, never twice", async () => {
    const [w] = await postMovements(db, [mv("WASTE", -1000)]);
    expect(await balanceQuantity(db, ctx.product)).toBe(18200);
    await reverseMovement(db, w.id);
    expect(await balanceQuantity(db, ctx.product)).toBe(19200);
    await expect(reverseMovement(db, w.id)).rejects.toThrow(StockError);
    const n = await db.select({ n: sql<number>`count(*)::int` }).from(s.stockMovements);
    expect(n[0].n).toBe(5); // nothing deleted
  });

  it("balance projection always equals the ledger", async () => {
    expect(await balanceQuantity(db, ctx.product)).toBe(await ledgerQuantity(db, ctx.product));
  });
});

describe("demo seed", () => {
  it("every product balance equals its ledger sum", async () => {
    const demo = createDb(new PGlite());
    await migrate(demo, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    await seedDemo(demo);
    const r = await demo.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM products p
      WHERE COALESCE((SELECT SUM(quantity) FROM stock_movements m WHERE m.product_id = p.id), 0)
         <> COALESCE((SELECT SUM(quantity) FROM stock_balances b WHERE b.product_id = p.id), 0)`);
    expect(r.rows[0].n).toBe(0);
  });
});

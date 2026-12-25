import { PGlite } from "@electric-sql/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "@/db/client";
import * as s from "@/db/schema";
import { applyScans, cleanCode, saveBarcode } from "../barcodes";
import { StockError } from "../stock";
import { loadProduct, receiveStock, type Actor } from "../stock-ops";
import { placeBalances } from "../stock-places";

let db: Database;
let actor: Actor;
let water: string; // pc, bought by pack of 12

const stock = async () => (await loadProduct(db, actor.organizationId, water)).quantity;

beforeAll(async () => {
  db = createDb(new PGlite());
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const [org] = await db.insert(s.organizations).values({ name: "Test" }).returning();
  const [resto] = await db.insert(s.restaurants).values({ organizationId: org.id, name: "R" }).returning();
  const [loc] = await db.insert(s.locations).values({ organizationId: org.id, restaurantId: resto.id, name: "Réserve" }).returning();
  const [cat] = await db.insert(s.categories).values({ organizationId: org.id, key: "X", name: "X" }).returning();
  const [pc] = await db.insert(s.units).values({ code: "pc", name: "pièce", dimension: "COUNT", factorToBase: "1" }).returning();
  const [p] = await db.insert(s.products).values({
    organizationId: org.id, categoryId: cat.id, defaultLocationId: loc.id, trackingMethod: "DIRECT_UNIT",
    name: "Eau 50 cl", sku: "W", stockUnitId: pc.id, purchaseUnitLabel: "Pack 12", conversionFactor: "12",
  }).returning();
  water = p.id;
  actor = { organizationId: org.id, restaurantId: resto.id };
  await receiveStock(db, actor, { productId: water, packs: 1, pricePerPack: 36 }); // 12 bottles at 3 MAD
});

describe("barcode scanning", () => {
  it("cleans what the scanner types", () => {
    expect(cleanCode(" 6111 2500\r\n")).toBe("61112500");
  });

  it("a pack code adds 12 bottles, a bottle code adds 1, valued at the average cost", async () => {
    await saveBarcode(db, actor.organizationId, { code: "PACK-TEST", productId: water, unitsPerScan: 12, label: "Pack 12" });
    await saveBarcode(db, actor.organizationId, { code: "ONE-TEST", productId: water, unitsPerScan: 1, label: "Bouteille" });
    await applyScans(db, actor, "IN", [{ productId: water, units: 24 }, { productId: water, units: 1 }]);
    expect(await stock()).toBe(37);
    expect(Number((await loadProduct(db, actor.organizationId, water)).avgCost)).toBeCloseTo(3, 4);
  });

  it("refuses the same code twice", async () => {
    await expect(saveBarcode(db, actor.organizationId, { code: "PACK-TEST", productId: water, unitsPerScan: 6, label: "x" })).rejects.toThrow(StockError);
  });

  it("a scan out removes stock, but never more than there is", async () => {
    await applyScans(db, actor, "OUT", [{ productId: water, units: 12 }]);
    expect(await stock()).toBe(25);
    await expect(applyScans(db, actor, "OUT", [{ productId: water, units: 26 }])).rejects.toThrow(StockError);
    expect(await stock()).toBe(25);
  });

  it("with a department: enters and leaves that department only", async () => {
    const [frigo] = await db.insert(s.locations).values({ ...actor, name: "Frigo" }).returning();
    await applyScans(db, actor, "IN", [{ productId: water, units: 5 }], frigo.id);
    expect(await stock()).toBe(30);
    // 25 are in the reserve, 5 in the fridge: 6 cannot leave the fridge, and nothing is taken elsewhere.
    await expect(applyScans(db, actor, "OUT", [{ productId: water, units: 6 }], frigo.id)).rejects.toThrow(/Frigo/);
    await applyScans(db, actor, "OUT", [{ productId: water, units: 2 }], frigo.id);
    const places = Object.fromEntries((await placeBalances(db, actor.organizationId, water)).map((p) => [p.name, p.quantity]));
    expect(places).toEqual({ "Réserve": 25, Frigo: 3 });
  });

  it("refuses a department of another restaurant group", async () => {
    const [org] = await db.insert(s.organizations).values({ name: "Autre" }).returning();
    const [resto] = await db.insert(s.restaurants).values({ organizationId: org.id, name: "A" }).returning();
    const [loc] = await db.insert(s.locations).values({ organizationId: org.id, restaurantId: resto.id, name: "Ailleurs" }).returning();
    await expect(applyScans(db, actor, "IN", [{ productId: water, units: 1 }], loc.id)).rejects.toThrow(StockError);
  });
});

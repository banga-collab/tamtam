import { PGlite } from "@electric-sql/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { and, eq } from "drizzle-orm";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "@/db/client";
import * as s from "@/db/schema";
import { StockError } from "../stock";
import { cancelMovement, loadProduct, receiveStock, removeStock, type Actor } from "../stock-ops";
import { quickCount } from "../stock-plus";
import { checkSplit, listPlaces, placeBalances, removePlace, splitReceived, transferMany, transferStock } from "../stock-places";
import { findByTag, placeTag, productTag, readTag } from "@/lib/tags";

let db: Database;
let actor: Actor;
let meat: string;
let cuisine: string, froid: string, frigo: string;

const at = async () => Object.fromEntries((await placeBalances(db, actor.organizationId, meat)).map((p) => [p.name, p.quantity]));

beforeAll(async () => {
  db = createDb(new PGlite());
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const [org] = await db.insert(s.organizations).values({ name: "Test" }).returning();
  const [resto] = await db.insert(s.restaurants).values({ organizationId: org.id, name: "R" }).returning();
  const mk = async (name: string) => (await db.insert(s.locations).values({ organizationId: org.id, restaurantId: resto.id, name }).returning())[0].id;
  cuisine = await mk("Cuisine"); froid = await mk("Chambre froide"); frigo = await mk("Frigo");
  const [cat] = await db.insert(s.categories).values({ organizationId: org.id, key: "X", name: "X" }).returning();
  const [g] = await db.insert(s.units).values({ code: "g", name: "g", dimension: "MASS", factorToBase: "1" }).returning();
  const [p] = await db.insert(s.products).values({ organizationId: org.id, categoryId: cat.id, defaultLocationId: cuisine, name: "Viande", sku: "V", stockUnitId: g.id, purchaseUnitLabel: "kg", conversionFactor: "1000", trackingMethod: "RECIPE_INGREDIENT" }).returning();
  actor = { organizationId: org.id, restaurantId: resto.id };
  meat = p.id;
});

describe("stock places", () => {
  it("20 kg in: 10 chambre froide, 5 frigo, 3 cuisine, 2 used at once → 18 kg left, value kept", async () => {
    await receiveStock(db, actor, { productId: meat, packs: 20, pricePerPack: 90 });
    const parts = [{ locationId: froid, quantity: 10_000 }, { locationId: frigo, quantity: 5_000 }, { locationId: cuisine, quantity: 3_000 }];
    await checkSplit(db, actor.organizationId, 20_000, parts, 2_000);
    await splitReceived(db, actor, { productId: meat, parts, direct: 2_000 });
    expect(await at()).toEqual({ Cuisine: 3_000, "Chambre froide": 10_000, Frigo: 5_000 });
    const p = await loadProduct(db, actor.organizationId, meat);
    expect(p.quantity).toBe(18_000);
    expect(Number(p.avgCost)).toBe(0.09); // a transfer never changes the cost
  });

  it("refuses a split bigger than what came in", async () => {
    await expect(checkSplit(db, actor.organizationId, 20_000, [{ locationId: froid, quantity: 19_000 }], 2_000)).rejects.toThrow(StockError);
  });

  it("refuses, before writing anything, a split the main place cannot cover (it was below zero)", async () => {
    // Cuisine holds 3 kg. Had it been 15 kg short, a 20 kg entry would leave 5 kg: 10 kg cannot leave.
    await expect(checkSplit(db, actor.organizationId, 1_000, [{ locationId: froid, quantity: 1_000 }], 0, meat)).resolves.toBeUndefined();
    await db.update(s.stockBalances).set({ quantity: "-15000" }).where(and(eq(s.stockBalances.productId, meat), eq(s.stockBalances.locationId, cuisine)));
    await expect(checkSplit(db, actor.organizationId, 20_000, [{ locationId: froid, quantity: 10_000 }], 0, meat)).rejects.toThrow(/dessous de zéro/);
    await expect(checkSplit(db, actor.organizationId, 20_000, [{ locationId: froid, quantity: 4_000 }], 1_000, meat)).resolves.toBeUndefined();
    await db.update(s.stockBalances).set({ quantity: "3000" }).where(and(eq(s.stockBalances.productId, meat), eq(s.stockBalances.locationId, cuisine)));
  });

  it("a transfer moves stock and refuses more than the place holds", async () => {
    await transferStock(db, actor, { productId: meat, fromLocationId: froid, toLocationId: frigo, quantity: 4_000 });
    expect(await at()).toEqual({ Cuisine: 3_000, "Chambre froide": 6_000, Frigo: 9_000 });
    await expect(transferStock(db, actor, { productId: meat, fromLocationId: froid, toLocationId: frigo, quantity: 7_000 })).rejects.toThrow(StockError);
    expect((await loadProduct(db, actor.organizationId, meat)).quantity).toBe(18_000);
  });

  it("a way out empties the main place first, then follows the stock: no place below zero", async () => {
    const m = await removeStock(db, actor, { productId: meat, quantity: 5_000, reason: "USED" }); // cuisine has only 3 kg
    expect(await at()).toEqual({ Cuisine: 0, "Chambre froide": 6_000, Frigo: 7_000 });
    // Cancelling the entry gives back both parts.
    await cancelMovement(db, actor, m.id);
    expect(await at()).toEqual({ Cuisine: 3_000, "Chambre froide": 6_000, Frigo: 9_000 });
  });

  it("counting one place corrects that place only", async () => {
    // Chambre froide holds 6 kg; 5.5 kg found there.
    const r = await quickCount(db, actor, [{ productId: meat, counted: 5_500 }], froid);
    expect(r.adjusted).toBe(1);
    expect(await at()).toEqual({ Cuisine: 3_000, "Chambre froide": 5_500, Frigo: 9_000 });
    const [item] = await db.select().from(s.inventoryCountItems);
    expect(Number(item.expectedQuantity)).toBe(6_000); // expected = that place, not the 18 kg total
  });

  it("counting the whole stock takes the gap from the main place first", async () => {
    await quickCount(db, actor, [{ productId: meat, counted: 13_500 }]); // 17.5 kg expected, 4 kg missing
    expect(await at()).toEqual({ Cuisine: 0, "Chambre froide": 5_500, Frigo: 8_000 });
  });

  it("an entry that was moved to another place cannot be cancelled until it is moved back", async () => {
    const before = await at();
    const entry = await receiveStock(db, actor, { productId: meat, packs: 50, pricePerPack: 90 });
    const full = (await at()).Cuisine;
    await transferStock(db, actor, { productId: meat, fromLocationId: cuisine, toLocationId: froid, quantity: full });
    await expect(cancelMovement(db, actor, entry.id)).rejects.toThrow(/Déplacer/);
    await transferStock(db, actor, { productId: meat, fromLocationId: froid, toLocationId: cuisine, quantity: full });
    await cancelMovement(db, actor, entry.id);
    expect(await at()).toEqual(before);
  });

  it("scanned products move together, or not at all", async () => {
    const before = await at();
    // Two scans of the same product are added up; more than the place holds moves nothing.
    await expect(transferMany(db, actor, { fromLocationId: froid, toLocationId: frigo, lines: [{ productId: meat, quantity: before["Chambre froide"] }, { productId: meat, quantity: 1 }] })).rejects.toThrow(/Rien n'a été déplacé/);
    expect(await at()).toEqual(before);
    await transferMany(db, actor, { fromLocationId: froid, toLocationId: frigo, lines: [{ productId: meat, quantity: 300 }, { productId: meat, quantity: 200 }] });
    expect(await at()).toEqual({ ...before, "Chambre froide": before["Chambre froide"] - 500, Frigo: before.Frigo + 500 });
    await transferMany(db, actor, { fromLocationId: frigo, toLocationId: froid, lines: [{ productId: meat, quantity: 500 }] });
    expect(await at()).toEqual(before);
  });

  it("a printed label points back to its product or its place", () => {
    expect(readTag(productTag(meat))).toEqual({ kind: "product", key: meat.slice(0, 8) });
    expect(readTag(placeTag(froid).toLowerCase())?.kind).toBe("place");
    expect(findByTag([{ id: cuisine }, { id: froid }], readTag(placeTag(froid))!.key)?.id).toBe(froid);
    expect(readTag("6111242100992")).toBeNull(); // a manufacturer barcode is never taken for a label
  });

  it("a wrong transfer can be cancelled: both sides come back", async () => {
    const before = await at();
    const [out] = await transferStock(db, actor, { productId: meat, fromLocationId: froid, toLocationId: frigo, quantity: 1_000 });
    await cancelMovement(db, actor, out.id);
    expect(await at()).toEqual(before);
    await expect(cancelMovement(db, actor, out.id)).rejects.toThrow(StockError); // not twice
  });

  it("a place is removed only when it is empty and not a main place; its history stays", async () => {
    const mk = await db.insert(s.locations).values({ organizationId: actor.organizationId, restaurantId: actor.restaurantId, name: "Cave" }).returning();
    const cave = mk[0].id;
    await transferStock(db, actor, { productId: meat, fromLocationId: froid, toLocationId: cave, quantity: 500 });
    await expect(removePlace(db, actor.organizationId, cave)).rejects.toThrow(/contient encore/);
    await expect(removePlace(db, actor.organizationId, cuisine)).rejects.toThrow(/contient encore|lieu principal/);
    await transferStock(db, actor, { productId: meat, fromLocationId: cave, toLocationId: froid, quantity: 500 });
    await removePlace(db, actor.organizationId, cave);
    expect((await listPlaces(db, actor.organizationId)).map((p) => p.name)).not.toContain("Cave");
    expect((await placeBalances(db, actor.organizationId, meat)).map((p) => p.name)).not.toContain("Cave");
    const kept = await db.select({ id: s.stockMovements.id }).from(s.stockMovements).where(eq(s.stockMovements.locationId, cave));
    expect(kept.length).toBe(2);
  });
});

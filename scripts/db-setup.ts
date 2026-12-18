/**
 * npm run db:setup  → apply migrations, seed demo data if the DB is empty
 * npm run db:reset  → delete the local database and start over
 * Stop `npm run dev` first: PGlite allows one process per data directory.
 *
 * With DATABASE_URL set, the same setup runs on that PostgreSQL server
 * (the online database). --reset is refused there: it never deletes an online database.
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { createPool, type Database } from "../src/db/client";
import * as schema from "../src/db/schema";
import { seedDemo } from "../src/db/demo-seed";

const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
const migrationsFolder = path.join(process.cwd(), "drizzle");

async function seedIfEmpty(db: Database, online = false) {
  const orgs = await db.select().from(schema.organizations);
  if (orgs.length === 0) {
    const t = Date.now();
    // Online without a chosen password: accounts get a random one nobody knows,
    // and the first visitor of the site chooses the real password on the sign-in page.
    const choose = online && (process.env.DEMO_PASSWORD ?? "").length < 8;
    if (choose) process.env.DEMO_PASSWORD = randomBytes(24).toString("hex");
    await seedDemo(db);
    if (choose) await db.update(schema.organizations).set({ settings: { setupPending: true } });
    console.log(`• Données de démonstration créées (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } else {
    console.log("• Base déjà initialisée — rien à faire");
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  // On Vercel the build runs this first: the online database is created and kept up to date on every deploy.
  if (!url && process.argv.includes("--online-only")) throw new Error("DATABASE_URL manque : ajoutez une base Postgres (Neon) au projet Vercel.");
  if (url) {
    if (process.argv.includes("--reset")) throw new Error("--reset n'efface jamais la base en ligne. Retirez DATABASE_URL pour la base locale.");
    const pool = createPool(url);
    const db = drizzlePg(pool, { schema });
    await migratePg(db, { migrationsFolder });
    console.log("• Migrations appliquées (base en ligne)");
    await seedIfEmpty(db as unknown as Database, true);
    await pool.end();
    return;
  }
  if (process.argv.includes("--reset")) {
    rmSync(dir, { recursive: true, force: true });
    console.log("• Base locale supprimée");
  }
  mkdirSync(path.dirname(dir), { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  console.log("• Migrations appliquées");
  await seedIfEmpty(db);
  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

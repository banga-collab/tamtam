import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import path from "node:path";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Two databases, same schema and same queries:
 * - DATABASE_URL set (online, e.g. Vercel + Neon) → a real PostgreSQL server through node-postgres.
 * - otherwise → PGlite (PostgreSQL compiled to WASM) stored in ./.data/pglite. Nothing to install.
 */
export type Database = PgliteDatabase<typeof schema>;

const DATA_DIR = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");

const g = globalThis as unknown as { __restaurantosDb?: Database };

/** A hosted database needs TLS; a local one (localhost) does not. */
export function createPool(url: string): Pool {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  return new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 5), ssl: local || /sslmode=disable/.test(url) ? undefined : true });
}

export function getDb(): Database {
  if (!g.__restaurantosDb) {
    const url = process.env.DATABASE_URL;
    g.__restaurantosDb = url
      ? (drizzlePg(createPool(url), { schema }) as unknown as Database)
      : drizzle(new PGlite(DATA_DIR), { schema });
  }
  return g.__restaurantosDb;
}

export function createDb(client: PGlite): Database {
  return drizzle(client, { schema });
}

export { schema };

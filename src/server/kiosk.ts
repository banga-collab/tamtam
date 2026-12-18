import "server-only";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { organizations, restaurants } from "@/db/schema";

/** The customer tablet has no sign-in: it always orders for the first restaurant. */
export async function kioskPlace() {
  const db = getDb();
  const [org] = await db.select().from(organizations).orderBy(asc(organizations.createdAt)).limit(1);
  if (!org) return null;
  const [resto] = await db.select().from(restaurants).where(eq(restaurants.organizationId, org.id)).limit(1);
  return resto ? { db, org, resto } : null;
}

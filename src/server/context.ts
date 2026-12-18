import "server-only";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { organizations, restaurants, roles, sessions, users } from "@/db/schema";
import { can, type ModuleKey } from "@/domain/permissions";

export const SESSION_COOKIE = "ros_session";
const SESSION_DAYS = 14;
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** Create a session and set its cookie. Only the token's hash is stored. */
export async function startSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);
  await getDb().insert(sessions).values({ userId, tokenHash: sha(token), expiresAt });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await getDb().delete(sessions).where(eq(sessions.tokenHash, sha(token)));
  jar.delete(SESSION_COOKIE);
}

/** The signed-in user, or null. */
export const getSession = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  // TEST MODE: no sign-in. Without a valid session, everyone is the first active owner.
  // Remove this fallback to bring the sign-in page back.
  if (!token) return openAccess();
  const [row] = await db
    .select({ user: users, role: roles })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(sessions.tokenHash, sha(token)), gt(sessions.expiresAt, new Date()), eq(users.isActive, true)));
  return row ?? openAccess();
});

async function openAccess() {
  const [row] = await getDb()
    .select({ user: users, role: roles })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.isActive, true), sql`${roles.permissions} @> ${JSON.stringify(["*"])}::jsonb`))
    .orderBy(asc(users.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * Current tenant and user. Redirects to the sign-in page when nobody is signed in.
 * Pass a module key to also require access to that module.
 */
export const getContext = cache(async (need?: ModuleKey) => {
  const session = await getSession();
  if (!session) redirect("/connexion");
  const db = getDb();
  const { user, role } = session;
  const [org] = await db.select().from(organizations).where(eq(organizations.id, user.organizationId));
  const [resto] = await db.select().from(restaurants).where(eq(restaurants.organizationId, org.id)).limit(1);
  const permissions = role.permissions ?? [];
  if (need && !can(permissions, need)) redirect("/acces-refuse");
  return { db, org, resto, user, role, permissions, can: (k: ModuleKey) => can(permissions, k) };
});

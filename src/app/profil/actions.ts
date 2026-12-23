"use server";

import { and, asc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { NAV } from "@/components/shell/nav";
import { getDb } from "@/db/client";
import { auditLogs, roles, users } from "@/db/schema";
import { can, PROFILES } from "@/domain/permissions";
import { endSession, getSession, startSession } from "@/server/context";

/**
 * TEST MODE: open the app as one of the profiles, without a password.
 * It exists only while the sign-in page is switched off (see getSession). It protects nothing:
 * it lets the restaurant try each profile's screens before real sign-in comes back.
 */
export async function useProfile(form: FormData): Promise<void> {
  const key = String(form.get("key") ?? "");
  const profile = PROFILES.find((p) => p.key === key);
  const current = await getSession();
  if (!profile || !current) redirect("/profil");
  const db = getDb();
  const orgId = current.user.organizationId;
  let [role] = await db.select().from(roles).where(and(eq(roles.organizationId, orgId), eq(roles.key, profile.key)));
  if (!role) [role] = await db.insert(roles).values({ organizationId: orgId, key: profile.key, name: profile.label, permissions: [...profile.modules] }).returning();
  let [person] = await db.select().from(users).where(and(eq(users.organizationId, orgId), eq(users.roleId, role.id), eq(users.isActive, true))).orderBy(asc(users.createdAt)).limit(1);
  // Nobody has this profile yet: a test account without a password, to be renamed in « Équipe et accès ».
  if (!person) {
    [person] = await db.insert(users).values({ organizationId: orgId, roleId: role.id, name: `Profil ${profile.label}`, email: `${profile.key.toLowerCase()}.${orgId.slice(0, 8)}@profil.tamtam.test` }).returning();
  }
  await endSession();
  await startSession(person.id);
  await db.insert(auditLogs).values({ organizationId: orgId, userId: person.id, action: "profile.use", entityType: "user", entityId: person.id, data: { profile: profile.key, from: current.user.id } });
  const perms = role.permissions ?? [];
  const first = NAV.flatMap((g) => g.items).find((i) => can(perms, i.module));
  redirect(first ? first.href : "/acces-refuse");
}

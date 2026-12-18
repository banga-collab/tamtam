"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLogs, roles, sessions, users } from "@/db/schema";
import { hashPassword } from "@/domain/passwords";
import { MODULES } from "@/domain/permissions";
import { getContext } from "@/server/context";
import { data, invalid, refused, type FormState } from "@/server/form";

const password = z.string().min(8, "Au moins 8 caractères").max(200);

const UserSchema = z.object({
  name: z.string().trim().min(2, "Nom requis"),
  email: z.string().trim().toLowerCase().email("E-mail invalide"),
  roleId: z.string({ message: "Choisissez un rôle" }).uuid("Choisissez un rôle"),
  password: password.optional().or(z.literal("")),
});

/** Is there still an active person with full access, other than `exceptUserId`? */
async function anotherOwnerExists(db: Awaited<ReturnType<typeof getContext>>["db"], orgId: string, exceptUserId: string) {
  const r = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM users u JOIN roles r ON r.id = u.role_id
    WHERE u.organization_id = ${orgId} AND u.is_active AND u.id <> ${exceptUserId} AND r.permissions @> '["*"]'::jsonb`);
  return r.rows[0].n > 0;
}

export async function saveUser(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("team");
  const p = UserSchema.safeParse(data(form));
  const safe = () => { const v = data(form); delete v.password; return v; };
  if (!p.success) return { ...invalid(form, p.error.issues)!, values: safe() };
  const d = p.data;
  const id = String(form.get("userId") ?? "");
  const [role] = await db.select().from(roles).where(and(eq(roles.id, d.roleId), eq(roles.organizationId, org.id)));
  if (!role) return { ok: false, message: "Rôle inconnu.", values: safe() };
  const [taken] = await db.select({ id: users.id }).from(users).where(and(eq(users.email, d.email), id ? ne(users.id, id) : undefined));
  if (taken) return { ok: false, message: "Vérifiez les champs signalés.", errors: { email: "Cet e-mail est déjà utilisé" }, values: safe() };

  if (id) {
    const [target] = await db.select().from(users).where(and(eq(users.id, id), eq(users.organizationId, org.id)));
    if (!target) return { ok: false, message: "Utilisateur introuvable." };
    if (!role.permissions.includes("*") && !(await anotherOwnerExists(db, org.id, id))) {
      return { ok: false, message: "Il doit rester au moins une personne avec tous les accès.", values: safe() };
    }
    await db.update(users).set({ name: d.name, email: d.email, roleId: role.id, ...(d.password ? { passwordHash: hashPassword(d.password) } : {}), updatedAt: new Date() }).where(eq(users.id, id));
    // A new password signs the person out everywhere.
    if (d.password && id !== user.id) await db.delete(sessions).where(eq(sessions.userId, id));
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "user.update", entityType: "user", entityId: id, data: { name: d.name, email: d.email, role: role.key, passwordChanged: !!d.password } });
  } else {
    if (!d.password) return { ok: false, message: "Vérifiez les champs signalés.", errors: { password: "Choisissez un mot de passe" }, values: safe() };
    const [row] = await db.insert(users).values({ organizationId: org.id, roleId: role.id, name: d.name, email: d.email, passwordHash: hashPassword(d.password) }).returning();
    await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "user.create", entityType: "user", entityId: row.id, data: { name: d.name, email: d.email, role: role.key } });
  }
  revalidatePath("/equipe");
  return { ok: true, message: id ? "Compte modifié." : `Compte créé pour ${d.name}.` };
}

/** Bloquer ou débloquer un compte. Un compte bloqué est déconnecté tout de suite. */
export async function toggleUser(id: string): Promise<FormState> {
  const { db, org, user } = await getContext("team");
  if (id === user.id) return { ok: false, message: "Vous ne pouvez pas bloquer votre propre compte." };
  const [target] = await db.select().from(users).where(and(eq(users.id, id), eq(users.organizationId, org.id)));
  if (!target) return { ok: false, message: "Utilisateur introuvable." };
  if (target.isActive && !(await anotherOwnerExists(db, org.id, id))) return { ok: false, message: "Il doit rester au moins une personne avec tous les accès." };
  await db.update(users).set({ isActive: !target.isActive, updatedAt: new Date() }).where(eq(users.id, id));
  if (target.isActive) await db.delete(sessions).where(eq(sessions.userId, id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: target.isActive ? "user.block" : "user.unblock", entityType: "user", entityId: id });
  revalidatePath("/equipe");
  return { ok: true, message: target.isActive ? `${target.name} ne peut plus se connecter.` : `${target.name} peut de nouveau se connecter.` };
}

/** Ce que chaque rôle peut ouvrir : cases m_<roleId>_<module>. Les rôles « tous les accès » ne changent pas. */
export async function saveRoles(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext("team");
  const all = await db.select().from(roles).where(eq(roles.organizationId, org.id));
  for (const r of all) {
    if (r.permissions.includes("*")) continue;
    const permissions = MODULES.map((m) => m.key).filter((k) => form.get(`m_${r.id}_${k}`) === "on");
    await db.update(roles).set({ permissions, updatedAt: new Date() }).where(eq(roles.id, r.id));
  }
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "roles.update", entityType: "role" });
  revalidatePath("/", "layout");
  return { ok: true, message: "Accès enregistrés." };
}

/** Changer son propre mot de passe. */
export async function changeMyPassword(_: FormState, form: FormData): Promise<FormState> {
  const { db, org, user } = await getContext();
  const p = password.safeParse(String(form.get("password") ?? ""));
  if (!p.success) return refused(null, "Le mot de passe doit faire au moins 8 caractères.");
  await db.update(users).set({ passwordHash: hashPassword(p.data), updatedAt: new Date() }).where(eq(users.id, user.id));
  await db.insert(auditLogs).values({ organizationId: org.id, userId: user.id, action: "user.password", entityType: "user", entityId: user.id });
  return { ok: true, message: "Mot de passe changé." };
}

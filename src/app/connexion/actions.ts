"use server";

import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { organizations, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/domain/passwords";
import { endSession, startSession } from "@/server/context";

export type LoginState = { message: string; email?: string } | null;

export async function login(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { message: "Entrez votre e-mail et votre mot de passe.", email };
  const [user] = await getDb().select().from(users).where(eq(users.email, email));
  // Same message whether the e-mail or the password is wrong.
  if (!user || !user.isActive || !verifyPassword(password, user.passwordHash)) return { message: "E-mail ou mot de passe incorrect.", email };
  await startSession(user.id);
  redirect("/");
}

/**
 * First visit of a freshly created online site: choose the password of the demo accounts.
 * Works once — the flag is cleared in the same statement that claims it.
 */
export async function choosePassword(_: LoginState, form: FormData): Promise<LoginState> {
  const password = String(form.get("password") ?? "");
  const again = String(form.get("again") ?? "");
  if (password.length < 8) return { message: "Le mot de passe doit faire au moins 8 caractères." };
  if (password !== again) return { message: "Les deux mots de passe ne sont pas identiques." };
  const db = getDb();
  const [org] = await db.select().from(organizations).limit(1);
  if (!org || org.settings.setupPending !== true) return { message: "Le mot de passe a déjà été choisi. Rechargez la page pour vous connecter." };
  const { setupPending: _flag, ...rest } = org.settings;
  const claimed = await db.update(organizations).set({ settings: rest })
    .where(sql`${organizations.id} = ${org.id} AND ${organizations.settings} ->> 'setupPending' = 'true'`).returning({ id: organizations.id });
  if (claimed.length === 0) return { message: "Le mot de passe a déjà été choisi. Rechargez la page pour vous connecter." };
  await db.update(users).set({ passwordHash: hashPassword(password) }).where(eq(users.organizationId, org.id));
  const [owner] = await db.select().from(users).where(eq(users.email, "owner@demo.restaurantos.test"));
  if (owner) await startSession(owner.id);
  redirect("/");
}

export async function logout() {
  await endSession();
  redirect("/connexion");
}

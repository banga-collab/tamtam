"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import { verifyPassword } from "@/domain/passwords";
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

export async function logout() {
  await endSession();
  redirect("/connexion");
}

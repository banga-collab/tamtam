import { asc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { organizations } from "@/db/schema";
import { getSession } from "@/server/context";
import { ChoosePasswordForm, LoginForm } from "./login-form";

export const metadata = { title: "Connexion" };

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  const [org] = await getDb().select().from(organizations).orderBy(asc(organizations.createdAt)).limit(1);
  return (
    <main className="grid min-h-screen place-items-center px-5">
      <div className="w-full max-w-[380px]">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-lg bg-accent text-[18px] font-semibold text-white">{(org?.productName ?? "R").slice(0, 1)}</div>
          <div>
            <h1 className="text-[20px] font-semibold">{org?.productName ?? "RestaurantOS"}</h1>
            <p className="text-[14px] text-muted">{org?.settings.setupPending === true ? "Mise en service" : "Connectez-vous pour continuer"}</p>
          </div>
        </div>
        <div className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-card">
          {org?.settings.setupPending === true ? <ChoosePasswordForm /> : <LoginForm />}
        </div>
        {/* Shown on your own PC only, never on the online site. */}
        {org?.isDemo && process.env.NODE_ENV !== "production" && (
          <p className="mt-4 rounded-lg bg-warn-soft px-3.5 py-3 text-[13.5px] text-warn">
            Données de démonstration. Compte propriétaire : owner@demo.restaurantos.test — mot de passe : demo1234.
            Autres comptes (même mot de passe) : stock@, cuisine@, caisse@demo.restaurantos.test.
          </p>
        )}
      </div>
    </main>
  );
}

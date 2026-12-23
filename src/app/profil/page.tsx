import { Calculator, ChefHat, Crown, FileSpreadsheet, UserCog, Warehouse } from "lucide-react";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { roles } from "@/db/schema";
import { MODULES, PROFILES } from "@/domain/permissions";
import { cn } from "@/lib/cn";
import { getSession } from "@/server/context";
import { useProfile } from "./actions";

export const metadata = { title: "Profils" };

const ICON = { OWNER: Crown, MANAGER: UserCog, STOCK_MANAGER: Warehouse, CASHIER: Calculator, KITCHEN: ChefHat, ACCOUNTANT: FileSpreadsheet } as const;

export default async function ProfilePage() {
  const session = await getSession();
  if (!session) redirect("/connexion");
  const saved = await getDb().select().from(roles).where(eq(roles.organizationId, session.user.organizationId));
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1040px] flex-col justify-center px-5 py-6">
      <h1 className="text-[30px] font-bold tracking-tight">Qui utilise la tablette ?</h1>
      <p className="mb-4 text-[16px] text-muted">Touchez votre profil : vous ne verrez que vos écrans.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PROFILES.map((p) => {
          const Icon = ICON[p.key];
          const now = session.role.key === p.key;
          // What the profile opens today: the ticks saved in « Équipe et accès » when they exist.
          const perms = saved.find((r) => r.key === p.key)?.permissions ?? [...p.modules];
          const opens = perms.includes("*") ? "Tous les écrans" : MODULES.filter((m) => perms.includes(m.key)).map((m) => m.label).join(" · ");
          return (
            <form key={p.key} action={useProfile}>
              <input type="hidden" name="key" value={p.key} />
              <button type="submit" className={cn("flex h-full min-h-[168px] w-full flex-col items-start gap-1.5 rounded-2xl border-2 bg-surface p-5 text-left shadow-card active:bg-subtle", now ? "border-accent" : "border-transparent")}>
                <span className="flex w-full items-center gap-3">
                  <span className="brand grid size-12 shrink-0 place-items-center rounded-full"><Icon className="size-6" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-[21px] font-bold leading-tight">{p.label}</span><span className="block text-[14px] text-muted">{p.who}</span></span>
                  {now && <span className="rounded-full bg-accent-soft px-3 py-1 text-[13px] font-semibold text-accent-ink">En cours</span>}
                </span>
                <span className="text-[15px] leading-snug text-ink-2">{opens || "Aucun écran pour l'instant"}</span>
              </button>
            </form>
          );
        })}
      </div>
      <p className="mt-4 rounded-xl bg-warn-soft px-4 py-3 text-[15px] text-warn">
        Mode test : aucun mot de passe n'est demandé, donc chacun peut choisir n'importe quel profil. Pour protéger les chiffres, il faudra remettre la connexion.
      </p>
    </main>
  );
}

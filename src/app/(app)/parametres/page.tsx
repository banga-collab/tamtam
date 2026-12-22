import { and, asc, eq } from "drizzle-orm";
import { ActionButton } from "@/components/ui/panel-form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PageForm } from "@/components/ui/page-form";
import { Card, CardHeader, PageHeader } from "@/components/ui/primitives";
import { categories, expenseCategories, locations } from "@/db/schema";
import { DEFAULT_RATES, ratesFrom, type PayrollRates } from "@/domain/payroll";
import { getContext } from "@/server/context";
import { removeLocation, saveIdentity, savePayrollRates } from "./actions";
import { AddItem, RenameItem, StartReal } from "./settings-ui";

export const metadata = { title: "Paramètres" };

const RATE_LABELS: Record<keyof PayrollRates, string> = {
  cnssEmployee: "CNSS, part du salarié (%)",
  cnssCeiling: "Plafond mensuel CNSS (MAD)",
  amoEmployee: "AMO, part du salarié (%)",
  cnssEmployer: "CNSS, part de l'employeur plafonnée (%)",
  employerUncapped: "Autres charges de l'employeur, non plafonnées (%)",
};

export default async function SettingsPage({ searchParams }: PageProps<"/parametres">) {
  const sp = await searchParams;
  const { db, org, resto, permissions } = await getContext("settings");
  const [locs, cats, ecats] = await Promise.all([
    db.select().from(locations).where(and(eq(locations.organizationId, org.id), eq(locations.isActive, true))).orderBy(asc(locations.createdAt)),
    db.select().from(categories).where(eq(categories.organizationId, org.id)).orderBy(asc(categories.sortOrder)),
    db.select().from(expenseCategories).where(eq(expenseCategories.organizationId, org.id)).orderBy(asc(expenseCategories.sortOrder)),
  ]);
  const rates = ratesFrom(org.settings);
  const list = (kind: "location" | "category" | "expense", title: string, hint: string, addTitle: string, items: { id: string; name: string }[]) => (
    <Card>
      <CardHeader title={title} hint={hint} action={<AddItem kind={kind} title={addTitle} />} />
      <ul className="border-t border-line">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-2 border-b border-line/70 px-5 py-1.5 text-[15px] last:border-0"><span className="min-w-0 flex-1">{i.name}</span><RenameItem kind={kind} id={i.id} name={i.name} />
            {kind === "location" && items.length > 1 && <ActionButton action={removeLocation.bind(null, i.id)} label="Retirer" confirm="Retirer ce lieu ?" variant="ghost" />}</li>
        ))}
      </ul>
    </Card>
  );

  return (
    <div className="animate-rise space-y-5">
      <PageHeader title="Paramètres" />
      {sp.pret === "1" && <p role="status" className="rounded-lg bg-ok-soft px-4 py-3 text-[15px] text-ok">Les données ont été effacées. Vous pouvez ajouter vos produits, vos fournisseurs et votre carte.</p>}

      <PageForm action={saveIdentity} submit="Enregistrer">
        <Card className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <label className="block"><span className="mb-1.5 block text-[14px] font-medium text-ink-2">Nom du logiciel (affiché en haut du menu)</span><input name="productName" defaultValue={org.productName} className={inputCls} /></label>
          <label className="block"><span className="mb-1.5 block text-[14px] font-medium text-ink-2">Nom du restaurant</span><input name="restaurantName" defaultValue={resto.name} className={inputCls} /></label>
        </Card>
      </PageForm>

      <div className="grid gap-5 lg:grid-cols-3">
        {list("location", "Lieux de stockage", "Réserve, chambre froide…", "Nouveau lieu de stockage", locs)}
        {list("category", "Familles de produits", "Pour ranger le stock", "Nouvelle famille de produits", cats)}
        {list("expense", "Catégories de charges", "Loyer, gaz, entretien…", "Nouvelle catégorie de charges", ecats)}
      </div>

      <PageForm action={savePayrollRates} submit="Enregistrer les taux">
        <Card>
          <CardHeader title="Retenues sur salaire (employés déclarés)" hint="À faire vérifier par votre comptable avant d'établir de vrais bulletins. Le barème de l'IR (loi de finances 2025) est fixe dans le logiciel." />
          <div className="grid gap-4 border-t border-line px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
            {(Object.keys(DEFAULT_RATES) as (keyof PayrollRates)[]).map((k) => (
              <label key={k} className="block"><span className="mb-1.5 block text-[14px] font-medium text-ink-2">{RATE_LABELS[k]}</span>
                <input name={k} defaultValue={String(rates[k]).replace(".", ",")} inputMode="decimal" className={cn(inputCls, "num")} /></label>
            ))}
          </div>
        </Card>
      </PageForm>

      {permissions.includes("*") && (
        <Card className="border-bad/30 px-5 py-5">
          <h2 className="text-[16px] font-semibold text-bad">Commencer avec mes vraies données</h2>
          <p className="mt-1 max-w-2xl text-[15px] leading-6 text-ink-2">
            Efface <b className="font-medium">tous</b> les produits, le stock, les ventes, les achats, les recettes, les charges, les employés et les autres comptes{org.isDemo ? " de la démonstration" : ""}.
            Sont gardés : votre compte, les lieux de stockage, les familles, les catégories de charges et les rôles. <b className="font-medium">C'est définitif.</b>
          </p>
          <StartReal />
        </Card>
      )}
    </div>
  );
}

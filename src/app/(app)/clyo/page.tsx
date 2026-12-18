import { Card, LinkButton, PageHeader, Badge } from "@/components/ui/primitives";
import { getContext } from "@/server/context";

export const metadata = { title: "Caisse Clyo" };

/** Honest status page: the Clyo link is not built, and this page says so. */
export default async function PosPage() {
  await getContext("settings");
  return (
    <div className="animate-rise">
      <PageHeader title="Caisse Clyo" description="Liaison entre votre caisse et ce logiciel." actions={<Badge tone="warn">Non connectée</Badge>} />
      <Card className="mb-5 px-6 py-5 text-[15px] leading-7 text-ink-2">
        <h2 className="mb-2 text-[16px] font-semibold text-ink">Où en est-on ?</h2>
        <p>La caisse Clyo n'est <b className="font-medium text-ink">pas encore reliée</b>. Aucune vente n'arrive automatiquement de la caisse : toutes les ventes affichées ici viennent d'une saisie ou d'un import.</p>
        <p className="mt-3">Votre caisse possède un service « ClyoWebApi ». Pour le brancher, il nous faut :</p>
        <ol className="mt-1 list-decimal space-y-1 pl-6">
          <li>la documentation de ClyoWebApi (à demander à votre revendeur Clyo) ;</li>
          <li>l'adresse du poste de caisse sur votre réseau et une clé d'accès ;</li>
          <li>un essai sur place, pour vérifier que chaque article de la caisse correspond à un plat de la carte.</li>
        </ol>
        <p className="mt-3">Ce qui est déjà prêt de notre côté : un même ticket reçu deux fois n'est compté qu'une fois, l'annulation d'une vente remet les ingrédients en stock, et chaque plat est relié à sa recette.</p>
      </Card>
      <Card className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
        <div>
          <h2 className="text-[16px] font-semibold">En attendant</h2>
          <p className="mt-1 text-[15px] text-muted">Saisissez les ventes du jour à la main, ou importez le journal des ventes.</p>
        </div>
        <div className="flex gap-2"><LinkButton href="/ventes/saisie" variant="primary">Saisir des ventes</LinkButton><LinkButton href="/ventes/import">Importer</LinkButton></div>
      </Card>
    </div>
  );
}

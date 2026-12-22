import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Card, PageHeader } from "@/components/ui/primitives";
import { getContext } from "@/server/context";
import { ImportForm } from "./import-form";

export const metadata = { title: "Importer des ventes" };

export default async function ImportSalesPage() {
  await getContext("sales");
  return (
    <div className="animate-rise">
      <Link href="/ventes" className="mb-4 inline-flex h-11 items-center gap-1.5 text-[15px] text-muted hover:text-ink"><ArrowLeft className="size-4" /> Retour aux ventes</Link>
      <PageHeader title="Importer des ventes" description="Pour charger d'un coup les ventes d'une journée ou d'une période." />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card><ImportForm /></Card>
        <Card className="self-start px-6 py-5 text-[15px] leading-6 text-ink-2">
          <h2 className="mb-2 text-[16px] font-semibold text-ink">Format attendu</h2>
          <p>Une ligne par article vendu :</p>
          <p className="num my-2 rounded-[10px] bg-subtle px-3 py-2 font-mono text-[13px]">date ; article ; quantité ; prix</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Date : 18/12/2026 ou 2026-12-18.</li>
            <li>Article : le même nom que sur votre carte (accents et majuscules sans importance).</li>
            <li>Prix : facultatif. Sans prix, celui de la carte est utilisé.</li>
          </ul>
          <p className="mt-3">Si une seule ligne pose problème, rien n'est importé et la liste des problèmes s'affiche. Le même fichier importé deux fois n'est compté qu'une fois.</p>
          <p className="mt-3 text-muted">Ce format est celui de ce logiciel. L'export de votre caisse Clyo devra peut-être être réarrangé dans un tableur pour s'y conformer.</p>
        </Card>
      </div>
    </div>
  );
}

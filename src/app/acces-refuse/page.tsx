import { LinkButton } from "@/components/ui/primitives";

export const metadata = { title: "Accès refusé" };

export default function Denied() {
  return (
    <main className="grid min-h-screen place-items-center px-5 text-center">
      <div>
        <h1 className="text-[22px] font-semibold">Vous n'avez pas accès à cette page</h1>
        <p className="mt-2 text-[15px] text-muted">Demandez au propriétaire de vous donner l'accès.</p>
        <div className="mt-5"><LinkButton href="/" variant="primary">Retour à l'accueil</LinkButton></div>
      </div>
    </main>
  );
}

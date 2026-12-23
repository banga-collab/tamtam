import { LinkButton } from "@/components/ui/primitives";

export const metadata = { title: "Accès refusé" };

export default function Denied() {
  return (
    <main className="grid min-h-screen place-items-center px-5 text-center">
      <div>
        <h1 className="text-[22px] font-semibold">Vous n'avez pas accès à cette page</h1>
        <p className="mt-2 text-[15px] text-muted">Votre profil n'ouvre pas cet écran. Le patron peut vous donner l'accès dans « Équipe et accès ».</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2"><LinkButton href="/" variant="primary">Retour à mes écrans</LinkButton><LinkButton href="/profil">Changer de profil</LinkButton></div>
      </div>
    </main>
  );
}

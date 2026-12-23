import { ArrowLeft, ClipboardList, Lock, ShoppingBag, UserRound } from "lucide-react";
import Link from "next/link";
import { PageGuide } from "@/components/shell/page-guide";
import { TouchKeypad } from "@/components/ui/touch-keypad";
import { roleLabel } from "@/domain/permissions";
import { getContext } from "@/server/context";

/** The till runs full screen, without the back-office menu. */
export default async function PosLayout({ children }: LayoutProps<"/">) {
  const { org, resto, user, role, can } = await getContext("sales");
  const link = "flex h-12 items-center gap-2 rounded-xl px-4 text-[15px] font-medium text-side-ink/80 hover:bg-white/10 active:bg-white/15";
  return (
    <div className="flex h-dvh flex-col bg-canvas print:h-auto">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-side px-3 text-side-ink">
        <Link href={can("reports") ? "/" : "/ventes"} className={link}><ArrowLeft className="size-5" /><span className="hidden sm:inline">Gestion</span></Link>
        <div className="mx-2 min-w-0 flex-1">
          <div className="truncate text-[16px] font-semibold">Caisse · {resto.name}</div>
          <div className="truncate text-[13px] text-side-ink/60">{roleLabel(role)} · {user.name}{org.isDemo ? " · données de démonstration" : ""}</div>
        </div>
        <Link href="/caisse" className={link}><ShoppingBag className="size-5" /><span className="hidden md:inline">Vente</span></Link>
        <Link href="/caisse/tickets" className={link}><ClipboardList className="size-5" /><span className="hidden md:inline">Tickets du jour</span></Link>
        <Link href="/caisse/cloture" className={link}><Lock className="size-5" /><span className="hidden md:inline">Clôture</span></Link>
        <Link href="/profil" className={link}><UserRound className="size-5" /><span className="hidden lg:inline">Profil</span></Link>
        <PageGuide floating />
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">{children}</main>
      <TouchKeypad />
    </div>
  );
}

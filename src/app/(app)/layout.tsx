import { TouchKeypad } from "@/components/ui/touch-keypad";
import { PageGuide } from "@/components/shell/page-guide";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar, type TopbarAlert } from "@/components/shell/topbar";
import { MODULES, roleLabel } from "@/domain/permissions";
import { qty } from "@/lib/format";
import { getContext } from "@/server/context";
import { stockOverview } from "@/server/dashboard";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await getContext();
  const { db, org, resto, user, role } = ctx;
  const allowed = MODULES.map((m) => m.key).filter((k) => ctx.can(k));
  const stock = ctx.can("stock") ? await stockOverview(db, org.id) : { alerts: [] };
  const alerts: TopbarAlert[] = stock.alerts.slice(0, 12).map((a) => ({
    id: a.id,
    title: a.name,
    detail:
      a.status === "out"
        ? "Rupture de stock"
        : `Reste ${qty(a.quantity, a.unit)}${a.daysLeft !== null ? ` · ~${Math.floor(a.daysLeft)} j d'autonomie` : ""}`,
    severity: a.status === "out" ? "bad" : "warn",
    href: `/produits/${a.id}`,
  }));

  return (
    <div className="flex min-h-screen">
      <Sidebar productName={org.productName} restaurantName={resto.name} allowed={allowed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar userName={user.name} roleName={roleLabel(role)} alerts={alerts} />
        {org.isDemo && (
          <p className="flex items-center gap-2 bg-warn-soft px-5 py-1.5 text-[14px] text-warn md:px-10 print:hidden">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />
            Données de démonstration, séparées de vos données réelles.
          </p>
        )}
        <main className="mx-auto w-full max-w-[1120px] flex-1 px-5 pb-32 pt-5 md:px-10 lg:pb-12"><PageGuide className="mb-5" />{children}</main>
        <TouchKeypad />
      </div>
    </div>
  );
}

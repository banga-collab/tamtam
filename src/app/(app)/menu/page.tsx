import Link from "next/link";
import { Card, PageHeader } from "@/components/ui/primitives";
import { NAV } from "@/components/shell/nav";
import { getContext } from "@/server/context";

export const metadata = { title: "Menu" };

/** Every page the signed-in role can open — the phone's full menu. */
export default async function MenuPage() {
  const ctx = await getContext();
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => ctx.can(i.module)) })).filter((g) => g.items.length);
  return (
    <div className="animate-rise">
      <PageHeader title="Menu" />
      <div className="space-y-5">
        {groups.map((g) => (
          <Card key={g.section} className="overflow-hidden">
            <h2 className="border-b border-line bg-subtle/60 px-5 py-2.5 text-[15px] font-medium">{g.section}</h2>
            <ul>
              {g.items.map((i) => (
                <li key={i.href} className="border-b border-line/70 last:border-0">
                  <Link href={i.href} className="flex h-14 items-center gap-3 px-5 text-[16px] hover:bg-subtle/50">
                    <i.icon className="size-5 text-muted" strokeWidth={1.75} /> {i.label}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}

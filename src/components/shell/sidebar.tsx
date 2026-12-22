"use client";

import { ChevronDown, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { NAV } from "./nav";

/** `allowed` lists the modules the signed-in role may open; the rest is not shown. */
const flatAll = NAV.flatMap((g) => g.items);

export function Sidebar({ productName, restaurantName, allowed }: { productName: string; restaurantName: string; allowed: string[] }) {
  const pathname = usePathname();
  const on = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));
  const isActive = (href: string) => on(href) || !!flatAll.find((i) => i.href === href)?.also?.some(on);
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => allowed.includes(i.module)) })).filter((g) => g.items.length);
  const flat = groups.flatMap((g) => g.items);

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col bg-side text-side-ink lg:flex">
        <div className="flex h-[72px] shrink-0 items-center gap-3 px-5">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-[16px] font-semibold text-white">{productName.slice(0, 1)}</div>
          <div className="min-w-0">
            <div className="truncate text-[16px] font-semibold text-white">{productName}</div>
            <div className="truncate text-[12.5px] text-side-muted">{restaurantName}</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-6" aria-label="Navigation principale">
          {groups.map((g) => {
            const list = (
              <ul>
                {g.items.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          cn("flex items-center gap-3 rounded-lg px-3.5 transition-colors", g.folded ? "h-11 text-[14.5px]" : "h-12 text-[15.5px]"),
                          active ? "bg-side-2 font-medium text-white" : "text-side-ink hover:bg-side-2/60 hover:text-white",
                        )}
                      >
                        <item.icon className={cn("size-[18px] shrink-0", active && "text-accent")} strokeWidth={1.75} />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            );
            if (!g.folded) return <div key={g.section} className="mt-1">{list}</div>;
            const here = g.items.some((i) => isActive(i.href));
            return (
              <details key={g.section + (here ? ":open" : "")} open={here} className="group mt-1">
                <summary className="flex h-11 cursor-pointer list-none items-center justify-between rounded-lg px-3.5 text-[13px] font-medium uppercase tracking-[0.05em] text-side-muted hover:bg-side-2/60 hover:text-white [&::-webkit-details-marker]:hidden">
                  {g.section}
                  <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                </summary>
                {list}
              </details>
            );
          })}
        </nav>
      </aside>

      {/* Phone: four shortcuts and the full menu */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-surface lg:hidden" aria-label="Navigation principale">
        {flat.slice(0, 4).map((item) => {
          const active = isActive(item.href);
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
              className={cn("flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[12px]", active ? "font-medium text-ink" : "text-muted")}>
              <item.icon className={cn("size-5", active && "text-accent")} strokeWidth={1.75} />
              <span className="max-w-full truncate px-1">{item.href === "/" ? "Accueil" : item.label}</span>
            </Link>
          );
        })}
        <Link href="/menu" className={cn("flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[12px]", pathname === "/menu" ? "font-medium text-ink" : "text-muted")}>
          <Menu className="size-5" strokeWidth={1.75} />
          Menu
        </Link>
      </nav>
    </>
  );
}

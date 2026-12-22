"use client";

import { Menu } from "lucide-react";
import Image from "next/image";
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
      {/* Tablet in landscape and larger: the sidebar, fixed to the edge. */}
      <aside className="sticky top-0 hidden h-dvh w-[256px] shrink-0 flex-col border-r border-line bg-surface text-ink lg:flex print:hidden">
        <div className="flex h-[76px] shrink-0 items-center gap-3 border-b border-line px-5">
          <Image src="/logo-tamtam.png" alt="" width={44} height={44} className="size-11 shrink-0 rounded-full" />
          <div className="min-w-0">
            <div className="truncate font-[family-name:var(--font-display)] text-[19px] font-semibold leading-tight tracking-[-0.02em] text-ink">{productName}</div>
            <div className="truncate text-[13px] text-muted">{restaurantName}</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Navigation principale">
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
                          "relative flex h-11 items-center gap-3 rounded-full px-3.5 text-[15px] transition-colors",
                          active ? "brand font-semibold" : "text-ink-2 hover:bg-fill hover:text-ink",
                        )}
                      >
                        <item.icon className={cn("size-5 shrink-0", active ? "text-white" : "text-muted")} strokeWidth={1.9} />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            );
            return (
              <div key={g.section} className={g.folded ? "mt-4" : undefined}>
                {g.folded && <p className="px-3 pb-1 text-[13px] font-semibold text-faint">{g.section}</p>}
                {list}
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Tablet in portrait and phone: the tab bar, fixed to the bottom edge. */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden" aria-label="Navigation principale">
        {[...flat.slice(0, 4).map((item) => ({ href: item.href, label: item.href === "/" ? "Accueil" : item.label, icon: item.icon, active: isActive(item.href) })),
          { href: "/menu", label: "Plus", icon: Menu, active: pathname === "/menu" }].map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.active ? "page" : undefined}
            className={cn("relative flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[12px]", t.active ? "font-semibold text-accent-ink" : "text-muted")}>
            {t.active && <span aria-hidden className="absolute inset-x-5 top-0 h-[3px] rounded-b-full bg-accent" />}
            <t.icon className="size-[22px]" strokeWidth={t.active ? 2.2 : 1.8} />
            <span className="max-w-full truncate px-0.5">{t.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}

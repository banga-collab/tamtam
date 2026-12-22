"use client";

import Link from "next/link";
import { Bell, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { logout } from "@/app/connexion/actions";
import { cn } from "@/lib/cn";

export interface TopbarAlert {
  id: string;
  title: string;
  detail: string;
  severity: "warn" | "bad";
  href: string;
}

export function Topbar({ userName, roleName, alerts }: { userName: string; roleName: string; alerts: TopbarAlert[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const initials = userName.split(" ").map((p) => p[0]).slice(0, 2).join("");

  return (
    <header className="sticky top-0 z-30 flex h-[68px] items-center justify-end gap-2.5 border-b border-line bg-surface px-5 md:px-10 print:hidden">
      {/* Real search: opens the stock list filtered by what was typed. */}
      <form action="/produits" role="search" className="relative mr-auto hidden w-full max-w-[360px] md:block">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-faint" strokeWidth={2} />
        <input name="q" type="search" placeholder="Chercher un produit…" aria-label="Chercher un produit dans le stock" className="h-11 w-full rounded-full border border-transparent bg-fill pl-11 pr-4 text-[16px] text-ink outline-none placeholder:text-faint focus:border-accent focus:bg-surface" />
      </form>
      <div className="relative">
        <button
          onClick={() => setOpen(!open)}
          className="relative flex h-11 items-center gap-2 rounded-full bg-fill px-4 text-[15px] font-medium text-ink active:bg-fill-strong"
          aria-label={`Alertes (${alerts.length})`}
          aria-expanded={open}
        >
          <Bell className="size-5" strokeWidth={2} />
          <span className="max-sm:hidden">Alertes</span>
          {alerts.length > 0 && (
            <span className="num grid h-[22px] min-w-[22px] place-items-center rounded-full bg-bad px-1.5 text-[13px] font-bold text-white">{alerts.length}</span>
          )}
        </button>
        {open && (
          <div className="animate-rise absolute right-0 top-[54px] w-[min(400px,calc(100vw-40px))] overflow-hidden rounded-[18px] bg-surface shadow-pop">
            <div className="px-5 pb-2 pt-4 text-[17px] font-semibold tracking-[-0.01em]">Produits à surveiller</div>
            <ul className="max-h-96 overflow-y-auto pb-2">
              {alerts.length === 0 && <li className="px-4 py-8 text-center text-[15px] text-muted">Tout est en ordre.</li>}
              {alerts.map((a) => (
                <li key={a.id}>
                  <Link href={a.href} onClick={() => setOpen(false)} className="mx-2 flex min-h-14 items-center gap-3 rounded-[8px] px-3 py-2 hover:bg-fill active:bg-fill">
                    <span className={cn("size-2.5 shrink-0 rounded-full", a.severity === "bad" ? "bg-bad" : "bg-warn")} />
                    <span className="min-w-0">
                      <span className="block truncate text-[16px] font-medium">{a.title}</span>
                      <span className="block text-[14px] text-muted">{a.detail}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2.5 pl-1">
        <span className="brand grid size-11 place-items-center rounded-full text-[15px] font-bold">{initials}</span>
        <span className="hidden leading-tight sm:block">
          <span className="block text-[15px] font-semibold">{userName}</span>
          <span className="block text-[13px] text-muted">{roleName}</span>
        </span>
        <form action={logout}>
          <button type="submit" aria-label="Se déconnecter" title="Se déconnecter" className="grid size-11 place-items-center rounded-full text-muted hover:bg-fill hover:text-ink">
            <LogOut className="size-5" />
          </button>
        </form>
      </div>
      {open && <button aria-hidden tabIndex={-1} className="fixed inset-0 -z-10 cursor-default" onClick={() => setOpen(false)} />}
    </header>
  );
}

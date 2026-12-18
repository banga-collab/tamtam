"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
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
    <header className="sticky top-0 z-30 flex h-[72px] items-center justify-end gap-3 border-b border-line bg-canvas/90 px-5 backdrop-blur md:px-10">
      <div className="relative">
        <button
          onClick={() => setOpen(!open)}
          className="relative flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-[14px] text-ink-2 hover:border-line-strong"
          aria-label={`Alertes (${alerts.length})`}
          aria-expanded={open}
        >
          <Bell className="size-[18px]" strokeWidth={1.75} />
          <span className="max-sm:hidden">Alertes</span>
          {alerts.length > 0 && (
            <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[12.5px] font-semibold text-white">{alerts.length}</span>
          )}
        </button>
        {open && (
          <div className="animate-rise absolute right-0 top-[52px] w-[min(380px,calc(100vw-40px))] overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
            <div className="border-b border-line px-4 py-3 text-[15px] font-medium">Produits à surveiller</div>
            <ul className="max-h-80 overflow-y-auto">
              {alerts.length === 0 && <li className="px-4 py-8 text-center text-[15px] text-muted">Tout est en ordre.</li>}
              {alerts.map((a) => (
                <li key={a.id}>
                  <Link href={a.href} onClick={() => setOpen(false)} className="flex gap-3 border-b border-line/70 px-4 py-3 last:border-0 hover:bg-subtle">
                    <span className={cn("mt-2 size-2 shrink-0 rounded-full", a.severity === "bad" ? "bg-bad" : "bg-warn")} />
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-medium">{a.title}</span>
                      <span className="block text-[13.5px] text-muted">{a.detail}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2.5 pl-1">
        <span className="grid size-10 place-items-center rounded-full bg-ink text-[13px] font-semibold text-canvas">{initials}</span>
        <span className="hidden leading-tight sm:block">
          <span className="block font-[family-name:var(--font-display)] text-[14px] font-medium">{userName}</span>
          <span className="block text-[12.5px] text-muted">{roleName}</span>
        </span>
        <form action={logout}>
          <button type="submit" aria-label="Se déconnecter" title="Se déconnecter" className="grid size-10 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink">
            <LogOut className="size-[18px]" />
          </button>
        </form>
      </div>
      {open && <button aria-hidden tabIndex={-1} className="fixed inset-0 -z-10 cursor-default" onClick={() => setOpen(false)} />}
    </header>
  );
}

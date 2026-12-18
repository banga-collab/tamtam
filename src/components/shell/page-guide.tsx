"use client";

import { ChevronDown, CircleHelp } from "lucide-react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { guideFor } from "./guides";

/** Folded "Comment ça marche ?" box. Opens by touch; stays out of the way otherwise. */
export function PageGuide({ className, dark, floating }: { className?: string; dark?: boolean; /** Till header: a small button, the guide opens over the screen. */ floating?: boolean }) {
  const path = usePathname();
  const g = guideFor(path);
  if (!g) return null;
  return (
    <details key={path} className={cn("group print:hidden", floating ? "relative" : "rounded-xl border", !floating && (dark ? "border-white/15 bg-white/5 text-white" : "border-accent/25 bg-accent-soft/60 text-ink"), className)}>
      <summary className={cn("flex min-h-12 cursor-pointer list-none items-center gap-2.5 text-[15px] font-medium [&::-webkit-details-marker]:hidden", floating ? "rounded-xl px-4 text-side-ink/80 hover:bg-white/10" : "px-4")}>
        <CircleHelp className={cn("size-5 shrink-0", floating ? "" : dark ? "text-white/80" : "text-accent")} />
        <span className={floating ? "hidden md:inline" : ""}>{floating ? "Aide" : "Comment ça marche ?"}</span>
        {!floating && <ChevronDown className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />}
      </summary>
      <div className={cn("space-y-3 text-[15px] leading-6", floating ? "absolute right-0 top-full z-50 mt-2 w-[min(92vw,420px)] rounded-xl border border-line bg-surface p-4 text-ink shadow-pop" : "px-4 pb-4")}>
        <p className="font-medium">{g.goal}</p>
        <ol className="space-y-1.5">
          {g.steps.map((s, i) => (
            <li key={s} className="flex gap-3">
              <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[13px] font-semibold", dark ? "bg-white/15" : "bg-accent text-white")}>{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        {g.tip && <p className={cn("rounded-lg px-3 py-2 text-[14px]", dark ? "bg-white/10" : "bg-surface text-ink-2")}><span className="font-semibold">Bon à savoir : </span>{g.tip}</p>}
      </div>
    </details>
  );
}

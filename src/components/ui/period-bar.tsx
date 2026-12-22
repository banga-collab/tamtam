import Link from "next/link";
import { cn } from "@/lib/cn";
import { PERIODS, type Period } from "@/server/period";
import { buttonCls } from "./primitives";
import { inputCls } from "./styles";

/**
 * Choose the period: one touch for the usual ones, or two dates.
 * `keep` holds the other filters of the page, so that changing the period does not lose them.
 */
export function PeriodBar({ path, period, keep = {} }: { path: string; period: Period; keep?: Record<string, string | undefined> }) {
  const extra = Object.entries(keep).filter(([, v]) => v);
  const tail = extra.map(([k, v]) => `&${k}=${encodeURIComponent(v!)}`).join("");
  return (
    <div className="mb-5 rounded-[var(--radius-card)] bg-surface px-4 py-4 shadow-card print:hidden">
      <div className="flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <Link key={p.key} href={`${path}?p=${p.key}${tail}`} aria-current={period.key === p.key ? "true" : undefined}
            className={cn("h-11 whitespace-nowrap rounded-full px-4 text-[15px] leading-[44px]", period.key === p.key ? "bg-accent-soft font-semibold text-accent-ink" : "bg-fill text-ink-2 hover:bg-fill-strong")}>
            {p.label}
          </Link>
        ))}
      </div>
      <form action={path} className="mt-3 flex flex-wrap items-end gap-3">
        {extra.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label className="block text-[14px] text-muted">Du
          <input type="date" name="d1" defaultValue={period.d1} required className={cn(inputCls, "mt-1 w-[170px]")} />
        </label>
        <label className="block text-[14px] text-muted">Au
          <input type="date" name="d2" defaultValue={period.d2} required className={cn(inputCls, "mt-1 w-[170px]")} />
        </label>
        <button type="submit" className={buttonCls(period.key === "custom" ? "primary" : "secondary")}>Afficher ces dates</button>
      </form>
    </div>
  );
}

import { isoDate } from "@/lib/format";

export type RangeKey = "today" | "yesterday" | "7d" | "30d" | "month";

export const RANGES: { key: RangeKey; label: string }[] = [
  { key: "today", label: "Aujourd'hui" },
  { key: "yesterday", label: "Hier" },
  { key: "7d", label: "7 jours" },
  { key: "30d", label: "30 jours" },
  { key: "month", label: "Ce mois" },
];

export interface DateRange {
  key: RangeKey;
  label: string;
  /** Inclusive start (local midnight). */
  from: Date;
  /** Exclusive end. */
  to: Date;
  /** True when the range ends now (day still running). */
  ongoing: boolean;
}

export function resolveRange(key: string | undefined, now = new Date()): DateRange {
  const k = (RANGES.find((r) => r.key === key)?.key ?? "today") as RangeKey;
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const tomorrow = new Date(midnight);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const label = RANGES.find((r) => r.key === k)!.label;
  const back = (days: number) => {
    const d = new Date(midnight);
    d.setDate(d.getDate() - days);
    return d;
  };
  switch (k) {
    case "yesterday":
      return { key: k, label, from: back(1), to: midnight, ongoing: false };
    case "7d":
      return { key: k, label, from: back(6), to: tomorrow, ongoing: true };
    case "30d":
      return { key: k, label, from: back(29), to: tomorrow, ongoing: true };
    case "month":
      return { key: k, label, from: new Date(now.getFullYear(), now.getMonth(), 1), to: tomorrow, ongoing: true };
    default:
      return { key: k, label, from: midnight, to: tomorrow, ongoing: true };
  }
}

/** Every calendar day in [from, to). */
export function eachDay(from: Date, to: Date): string[] {
  const out: string[] = [];
  for (const d = new Date(from); d < to; d.setDate(d.getDate() + 1)) out.push(isoDate(d));
  return out;
}

export function daysInMonthOf(iso: string): number {
  const [y, m] = iso.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

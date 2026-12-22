import { isoDate } from "@/lib/format";

/** A period chosen on screen: quick choices, or two dates. */
export interface Period {
  /** Quick choice in use, or "custom" for two dates. */
  key: string;
  label: string;
  /** Inclusive start (local midnight). */
  from: Date;
  /** Exclusive end. */
  to: Date;
  /** First and last day, as YYYY-MM-DD (both included). */
  d1: string;
  d2: string;
  days: number;
}

export const PERIODS: { key: string; label: string }[] = [
  { key: "today", label: "Aujourd'hui" },
  { key: "7d", label: "7 jours" },
  { key: "30d", label: "30 jours" },
  { key: "month", label: "Ce mois" },
  { key: "lastmonth", label: "Mois dernier" },
  { key: "year", label: "Cette année" },
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const local = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const fr = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

function build(key: string, label: string, first: Date, last: Date): Period {
  const days = Math.round((plus(last, 1).getTime() - first.getTime()) / 86_400_000);
  return { key, label, from: first, to: plus(last, 1), d1: isoDate(first), d2: isoDate(last), days };
}

type Params = Record<string, string | string[] | undefined>;

/** Reads ?p=<quick choice> or ?d1=…&d2=… (two dates). Default: this month, up to today. */
export function parsePeriod(sp: Params | URLSearchParams, now = new Date()): Period {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) ?? undefined : typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d1 = get("d1"), d2 = get("d2");
  if (d1 && d2 && DAY.test(d1) && DAY.test(d2)) {
    let a = local(d1), b = local(d2);
    if (!isNaN(a.getTime()) && !isNaN(b.getTime())) {
      if (a > b) [a, b] = [b, a];
      if (b > today) b = today;
      if (a > b) a = b;
      // Two years at most: enough for any comparison, and the page stays fast.
      if ((b.getTime() - a.getTime()) / 86_400_000 > 731) a = plus(b, -731);
      return build("custom", isoDate(a) === isoDate(b) ? fr(a) : `Du ${fr(a)} au ${fr(b)}`, a, b);
    }
  }
  const key = PERIODS.find((p) => p.key === get("p"))?.key ?? "month";
  const label = PERIODS.find((p) => p.key === key)!.label;
  switch (key) {
    case "today": return build(key, label, today, today);
    case "7d": return build(key, label, plus(today, -6), today);
    case "30d": return build(key, label, plus(today, -29), today);
    case "lastmonth": return build(key, label, new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0));
    case "year": return build(key, label, new Date(now.getFullYear(), 0, 1), today);
    default: return build(key, label, new Date(now.getFullYear(), now.getMonth(), 1), today);
  }
}

/** The same number of days, just before: to compare. */
export function previousPeriod(p: Period): Period {
  const last = plus(p.from, -1);
  return build("prev", "Période précédente", plus(last, -(p.days - 1)), last);
}

/** Address parameters that give the same period again. */
export const periodQuery = (p: Period) => (p.key === "custom" ? `d1=${p.d1}&d2=${p.d2}` : `p=${p.key}`);

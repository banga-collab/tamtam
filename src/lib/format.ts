export const LOCALE = "fr-MA";
export const CURRENCY = "MAD";

const money0 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const money2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

/** 12 345 MAD — whole dirhams for dashboards. */
export function mad(n: number, opts: { decimals?: boolean; sign?: boolean } = {}) {
  const f = opts.decimals ? money2 : money0;
  // The narrow space of fr-FR is missing from the font: use the plain non-breaking one.
  const s = f.format(Math.abs(n)).replace(/\u202f/g, "\u00a0");
  const sign = n < 0 ? "−" : opts.sign && n > 0 ? "+" : "";
  return `${sign}${s} MAD`;
}

export function n(v: number) {
  return num.format(v).replace(/\u202f/g, "\u00a0");
}

export function pct(v: number, digits = 1) {
  return `${v.toFixed(digits).replace(".", ",")} %`;
}

/** Human quantity in a sensible unit: 4 800 ml → 4,8 L ; 2 500 g → 2,5 kg. */
export function qty(v: number, unit: string) {
  if (unit === "g" && Math.abs(v) >= 1000) return `${num.format(v / 1000)} kg`;
  if (unit === "ml" && Math.abs(v) >= 1000) return `${num.format(v / 1000)} L`;
  if (unit === "pc") return `${num.format(v)} pc`;
  return `${num.format(v)} ${unit}`;
}

export function isoDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function dateLong(d: Date) {
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export function dateShort(d: Date | string) {
  const x = typeof d === "string" ? new Date(d.length === 10 ? `${d}T12:00:00` : d) : d;
  return x.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
}

export function timeShort(d: Date) {
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

export function monthLabel(d: Date) {
  const s = d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

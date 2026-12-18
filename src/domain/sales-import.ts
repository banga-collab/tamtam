/**
 * Import of a sales journal pasted or uploaded as text.
 * One line per item sold:   date ; article ; quantité ; prix unitaire (facultatif)
 * Separators ; , or tab. Dates: 2026-12-18 or 18/12/2026. A header line is ignored.
 */
export interface ImportLine { line: number; date: string; name: string; quantity: number; unitPrice?: number }
export interface ImportResult { lines: ImportLine[]; errors: { line: number; message: string }[] }

/** "Café au Lait " → "cafe au lait": names are matched without accents, case or extra spaces. */
export const fold = (t: string) =>
  t.toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

const num = (t: string) => Number(t.replace(/[\s\u202f\u00a0]/g, "").replace(",", "."));

function parseDate(t: string): string | null {
  const s = t.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) {
    const f = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s);
    if (f) m = [f[0], f[3], f[2].padStart(2, "0"), f[1].padStart(2, "0")] as unknown as RegExpExecArray;
  }
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function parseSalesText(text: string): ImportResult {
  const out: ImportResult = { lines: [], errors: [] };
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  rows.forEach((raw, i) => {
    if (!raw.trim()) return;
    const sep = raw.includes(";") ? ";" : raw.includes("\t") ? "\t" : ",";
    const c = raw.split(sep).map((x) => x.trim().replace(/^"|"$/g, ""));
    const date = parseDate(c[0] ?? "");
    if (!date) {
      if (i === 0) return; // header
      out.errors.push({ line: i + 1, message: "Date illisible" });
      return;
    }
    const quantity = num(c[2] ?? "");
    if (!c[1]) return void out.errors.push({ line: i + 1, message: "Nom de l'article manquant" });
    if (!(quantity > 0)) return void out.errors.push({ line: i + 1, message: "Quantité invalide" });
    const price = c[3] ? num(c[3]) : undefined;
    if (price !== undefined && !(price >= 0)) return void out.errors.push({ line: i + 1, message: "Prix invalide" });
    out.lines.push({ line: i + 1, date, name: c[1], quantity, unitPrice: price });
  });
  return out;
}

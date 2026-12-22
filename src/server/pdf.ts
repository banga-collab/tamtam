import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

/**
 * A small writer for A4 reports: title block, figure tiles, tables that continue on the next page.
 * Built-in fonts only (no file to load), so it runs the same online and on a PC.
 */

const W = 595.28, H = 841.89, M = 42;
const INK = rgb(0.11, 0.11, 0.12), MUTED = rgb(0.39, 0.39, 0.42), LINE = rgb(0.88, 0.9, 0.93);
const ORANGE = rgb(0.91, 0.35, 0.05), SOFT = rgb(0.96, 0.965, 0.98), NIGHT = rgb(0.08, 0.1, 0.17);
const GREEN = rgb(0.14, 0.54, 0.24), RED = rgb(0.84, 0, 0.08);

/** The built-in fonts know Latin-1 only: swap the few characters they lack. */
const clean = (v: string) => v
  .replace(/[\u202f\u00a0\u2009]/g, " ").replace(/\u2212/g, "-").replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, "...").replace(/\u2192/g, "->")
  .replace(/[^\x20-\x7e\u00a1-\u00ff\u0152\u0153\u2013\u2014\u20ac]/g, "");

export type Tone = "ok" | "bad" | "muted" | undefined;
export interface Column { label: string; width: number; align?: "left" | "right" }
export type Cell = string | { text: string; tone?: Tone; bold?: boolean };

export class Report {
  private page!: PDFPage;
  private y = 0;
  private n = 0;
  private constructor(private doc: PDFDocument, private font: PDFFont, private bold: PDFFont, private footer: string, private logo: PDFImage | null) {}

  static async create(opts: { footer: string; logoPng?: Uint8Array | null }) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
    let logo: PDFImage | null = null;
    if (opts.logoPng) { try { logo = await doc.embedPng(opts.logoPng); } catch { logo = null; } }
    const r = new Report(doc, font, bold, clean(opts.footer), logo);
    r.newPage();
    return r;
  }

  private newPage() {
    this.page = this.doc.addPage([W, H]);
    this.n++;
    this.y = H - M;
    this.page.drawText(this.footer, { x: M, y: 24, size: 8, font: this.font, color: MUTED });
    const p = `Page ${this.n}`;
    this.page.drawText(p, { x: W - M - this.font.widthOfTextAtSize(p, 8), y: 24, size: 8, font: this.font, color: MUTED });
  }

  private need(h: number) { if (this.y - h < 48) this.newPage(); }

  private text(t: string, x: number, y: number, size: number, o: { bold?: boolean; color?: ReturnType<typeof rgb>; right?: number; max?: number } = {}) {
    const f = o.bold ? this.bold : this.font;
    let s = clean(t);
    if (o.max) while (s.length > 1 && f.widthOfTextAtSize(s, size) > o.max) s = s.slice(0, -2) + ".";
    const w = f.widthOfTextAtSize(s, size);
    this.page.drawText(s, { x: o.right !== undefined ? o.right - w : x, y, size, font: f, color: o.color ?? INK });
  }

  /** Logo, name of the place, title of the report and its period. */
  header(place: string, title: string, period: string) {
    if (this.logo) this.page.drawImage(this.logo, { x: M, y: this.y - 52, width: 52, height: 52 });
    const x = this.logo ? M + 66 : M;
    this.text(place, x, this.y - 12, 10, { color: MUTED });
    this.text(title, x, this.y - 34, 22, { bold: true });
    this.text(period, x, this.y - 50, 11, { color: MUTED });
    this.y -= 66;
    this.page.drawRectangle({ x: M, y: this.y, width: W - 2 * M, height: 3, color: ORANGE });
    this.y -= 18;
  }

  /** A row of figures: label above, value below. */
  tiles(items: { label: string; value: string; sub?: string; tone?: Tone }[]) {
    const gap = 10, w = (W - 2 * M - gap * (items.length - 1)) / items.length, h = 62;
    this.need(h + 14);
    items.forEach((it, i) => {
      const x = M + i * (w + gap);
      this.page.drawRectangle({ x, y: this.y - h, width: w, height: h, color: SOFT });
      this.text(it.label, x + 10, this.y - 17, 9, { color: MUTED, max: w - 20 });
      this.text(it.value, x + 10, this.y - 38, 15, { bold: true, color: it.tone === "ok" ? GREEN : it.tone === "bad" ? RED : INK, max: w - 20 });
      if (it.sub) this.text(it.sub, x + 10, this.y - 52, 8, { color: MUTED, max: w - 20 });
    });
    this.y -= h + 16;
  }

  section(title: string, note?: string) {
    // Room for the title, the heading row and two lines: a title never stays alone at the foot of a page.
    this.need(125);
    this.y -= 4;
    this.text(title, M, this.y - 12, 13, { bold: true });
    if (note) this.text(note, M, this.y - 26, 8.5, { color: MUTED, max: W - 2 * M });
    this.y -= note ? 36 : 22;
  }

  /** A table. The heading row is repeated when the table goes on to another page. */
  table(cols: Column[], rows: Cell[][], total?: Cell[]) {
    const scale = (W - 2 * M) / cols.reduce((a, c) => a + c.width, 0);
    const xs: number[] = []; let x = M;
    for (const c of cols) { xs.push(x); x += c.width * scale; }
    const head = () => {
      this.page.drawRectangle({ x: M, y: this.y - 20, width: W - 2 * M, height: 20, color: NIGHT });
      cols.forEach((c, i) => this.text(c.label.toUpperCase(), xs[i] + 6, this.y - 13.5, 7.5, { bold: true, color: rgb(1, 1, 1), right: c.align === "right" ? xs[i] + c.width * scale - 6 : undefined }));
      this.y -= 20;
    };
    const line = (cells: Cell[], strong = false) => {
      cells.forEach((cell, i) => {
        const c = typeof cell === "string" ? { text: cell } : cell, w = cols[i].width * scale;
        this.text(c.text, xs[i] + 6, this.y - 13, 9.5, { bold: strong || c.bold, max: w - 12, right: cols[i].align === "right" ? xs[i] + w - 6 : undefined,
          color: c.tone === "ok" ? GREEN : c.tone === "bad" ? RED : c.tone === "muted" ? MUTED : INK });
      });
      this.y -= 19;
      this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: strong ? 1 : 0.5, color: strong ? INK : LINE });
    };
    this.need(60);
    head();
    if (rows.length === 0) { this.text("Rien sur cette période.", M + 6, this.y - 14, 9.5, { color: MUTED }); this.y -= 22; }
    for (const r of rows) { if (this.y - 19 < 48) { this.newPage(); head(); } line(r); }
    if (total) { if (this.y - 19 < 48) { this.newPage(); head(); } line(total, true); }
    this.y -= 14;
  }

  note(t: string) { this.need(16); this.text(t, M, this.y - 9, 8.5, { color: MUTED, max: W - 2 * M }); this.y -= 18; }

  save() { return this.doc.save(); }
}

import { and, asc, eq } from "drizzle-orm";
import { toBuffer } from "bwip-js/node";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { locations, products } from "@/db/schema";
import { placeTag, productTag } from "@/lib/tags";
import { getContext } from "@/server/context";

/**
 * A4 sheet of 65 self-adhesive labels: 5 columns × 13 rows, 38 × 21.2 mm each, side by side with no gap,
 * 10 mm from the left edge and 10.32 mm from the top — the grid of the restaurant's own label sheets (their Illustrator template).
 * A PDF, so the positions are exact: print at 100 %, never "fit to page".
 * Article label: the barcode and the name only. An article can be in several departments, so none is written on it.
 * Department label: the barcode, the word « Département » and its name.
 */
const MM = 72 / 25.4;
const SHEET = { cols: 5, rows: 13, w: 38, h: 21.2, left: 10, top: 10.32, gapX: 0 };
const PER_PAGE = SHEET.cols * SHEET.rows;

// The built-in PDF fonts only know Western European letters.
const plain = (v: string) => v.replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"').replace(/[–—]/g, "-").replace(/œ/g, "oe").replace(/Œ/g, "OE").replace(/[^\x20-\x7e\u00a0-\u00ff]/g, "").trim();
const fit = (text: string, font: PDFFont, size: number, max: number) => {
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t, size) > max) t = t.slice(0, -1);
  return t.length < text.length ? t.slice(0, -1).trimEnd() + "." : t;
};

/** The name on one line, or on two when it is long. */
const wrap = (text: string, font: PDFFont, size: number, max: number) => {
  const words = text.split(/\s+/);
  let first = words.shift() ?? "";
  while (words.length > 0 && font.widthOfTextAtSize(`${first} ${words[0]}`, size) <= max) first += ` ${words.shift()}`;
  return words.length > 0 ? [first, words.join(" ")] : [first];
};

export async function GET(req: Request) {
  const { db, org } = await getContext("stock");
  const url = new URL(req.url);
  const show = url.searchParams.get("f") || "all";
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 60);
  const outline = url.searchParams.get("cadre") === "1";

  const [places, prods] = await Promise.all([
    db.select({ id: locations.id, name: locations.name }).from(locations).where(and(eq(locations.organizationId, org.id), eq(locations.isActive, true))).orderBy(asc(locations.name)),
    db.select({ id: products.id, name: products.name, cat: products.categoryId }).from(products)
      .where(and(eq(products.organizationId, org.id), eq(products.isActive, true))).orderBy(asc(products.name)),
  ]);

  const labels: { code: string; dept?: string; name: string }[] = [];
  if (show === "all" || show === "places") for (const p of places) labels.push({ code: placeTag(p.id), dept: "Département", name: p.name });
  if (show !== "places") {
    for (const p of prods) {
      if (!(show === "all" || show === "products" || p.cat === show)) continue;
      if (q && !p.name.toLowerCase().includes(q)) continue;
      labels.push({ code: productTag(p.id), name: p.name });
    }
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Étiquettes - ${org.productName}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0, 0, 0);

  for (let i = 0; i < Math.max(labels.length, 1); i += PER_PAGE) {
    const page = pdf.addPage([210 * MM, 297 * MM]);
    for (const [k, l] of labels.slice(i, i + PER_PAGE).entries()) {
      const col = k % SHEET.cols, row = Math.floor(k / SHEET.cols);
      const x = (SHEET.left + col * (SHEET.w + SHEET.gapX)) * MM;
      const top = (297 - SHEET.top - row * SHEET.h) * MM; // top edge of the label, from the bottom of the page
      const w = SHEET.w * MM, h = SHEET.h * MM;
      if (outline) page.drawRectangle({ x, y: top - h, width: w, height: h, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.3 });

      // Bars: 30 mm wide, 9 mm high, with white space on both sides so the reader finds the edges.
      const png = await pdf.embedPng(await toBuffer({ bcid: "code128", text: l.code, scale: 6, height: 6, includetext: false, paddingwidth: 0 }));
      const bw = 29 * MM, bh = 9 * MM;
      page.drawImage(png, { x: x + (w - bw) / 2, y: top - 1.8 * MM - bh, width: bw, height: bh });

      const max = w - 4 * MM;
      const center = (text: string, font: PDFFont, size: number, y: number) => {
        const t = fit(plain(text), font, size, max);
        page.drawText(t, { x: x + (w - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color: ink });
      };
      if (l.dept) {
        center(l.dept.toUpperCase(), regular, 5.5, top - 13.6 * MM);
        center(l.name, bold, 7.5, top - 16.8 * MM);
      } else {
        const [a, b] = wrap(plain(l.name), bold, 7.5, max);
        center(a, bold, 7.5, top - (b ? 13.8 : 15.4) * MM);
        if (b) center(b, bold, 7.5, top - 16.8 * MM);
      }
      center(l.code, regular, 4.5, top - 19.4 * MM);
    }
  }

  const bytes = await pdf.save();
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="etiquettes-65-par-page.pdf"`, "Cache-Control": "no-store" },
  });
}

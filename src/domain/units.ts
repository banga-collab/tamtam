/**
 * Unit conversions. Stock is always stored in the product's stock unit.
 * Never add a purchase-unit quantity to a stock-unit quantity without
 * going through these functions.
 */

export type Dimension = "MASS" | "VOLUME" | "COUNT";

export interface UnitDef {
  code: string;
  dimension: Dimension;
  /** Factor to the dimension's base unit (g, ml, piece). */
  factorToBase: number;
}

export const SYSTEM_UNITS: (UnitDef & { name: string })[] = [
  { code: "g", name: "Gramme", dimension: "MASS", factorToBase: 1 },
  { code: "kg", name: "Kilogramme", dimension: "MASS", factorToBase: 1000 },
  { code: "ml", name: "Millilitre", dimension: "VOLUME", factorToBase: 1 },
  { code: "cl", name: "Centilitre", dimension: "VOLUME", factorToBase: 10 },
  { code: "L", name: "Litre", dimension: "VOLUME", factorToBase: 1000 },
  { code: "pc", name: "Pièce", dimension: "COUNT", factorToBase: 1 },
];

/** Quantities are kept at 4 decimals, like the NUMERIC(18,4) DB columns. */
export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10_000) / 10_000;
}

export class UnitConversionError extends Error {}

/** Convert between two units of the same dimension (e.g. kg → g, L → ml). */
export function convert(quantity: number, from: UnitDef, to: UnitDef): number {
  if (from.dimension !== to.dimension) {
    throw new UnitConversionError(
      `Impossible de convertir ${from.code} (${from.dimension}) en ${to.code} (${to.dimension})`,
    );
  }
  if (!(from.factorToBase > 0) || !(to.factorToBase > 0)) {
    throw new UnitConversionError("Facteur de conversion invalide");
  }
  return round4((quantity * from.factorToBase) / to.factorToBase);
}

/**
 * Purchase units → stock units.
 * Example: 5 cartons, each 12 bottles of 1 L, stock unit L → factor 12 → 60 L.
 */
export function purchaseToStock(purchaseQuantity: number, conversionFactor: number): number {
  if (!(conversionFactor > 0)) throw new UnitConversionError("Facteur de conversion invalide");
  return round4(purchaseQuantity * conversionFactor);
}

/** Unit price per purchase unit → cost per stock unit. */
export function purchasePriceToStockCost(pricePerPurchaseUnit: number, conversionFactor: number): number {
  if (!(conversionFactor > 0)) throw new UnitConversionError("Facteur de conversion invalide");
  return round4(pricePerPurchaseUnit / conversionFactor);
}

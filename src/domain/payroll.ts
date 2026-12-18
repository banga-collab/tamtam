/**
 * Retenues légales sur salaire (Maroc) — CNSS, AMO, IR.
 *
 * The rates below are defaults written from the rules in force in 2025
 * (CNSS 4,48 % plafonnée à 6 000 MAD, AMO 2,26 %, barème IR de la loi de
 * finances 2025). They are editable in Paramètres and MUST be confirmed with
 * the restaurant's accountant before real payslips are issued.
 */
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface PayrollRates {
  /** Part salariale CNSS, en %. */
  cnssEmployee: number;
  /** Plafond mensuel de la CNSS, en MAD. */
  cnssCeiling: number;
  /** Part salariale AMO, en %. */
  amoEmployee: number;
  /** Part patronale plafonnée (prestations sociales), en %. */
  cnssEmployer: number;
  /** Part patronale non plafonnée (allocations familiales + formation + AMO), en %. */
  employerUncapped: number;
}

export const DEFAULT_RATES: PayrollRates = {
  cnssEmployee: 4.48,
  cnssCeiling: 6000,
  amoEmployee: 2.26,
  cnssEmployer: 8.98,
  employerUncapped: 6.4 + 1.6 + 4.11,
};

export function ratesFrom(settings: Record<string, unknown> | null | undefined): PayrollRates {
  const saved = (settings?.payroll ?? {}) as Partial<PayrollRates>;
  const out = { ...DEFAULT_RATES };
  for (const k of Object.keys(out) as (keyof PayrollRates)[]) {
    const v = Number(saved[k]);
    if (Number.isFinite(v) && v >= 0) out[k] = v;
  }
  return out;
}

/** Barème annuel de l'IR : [plafond de la tranche, taux %, somme à déduire]. */
const IR_BRACKETS: [number, number, number][] = [
  [40_000, 0, 0],
  [60_000, 10, 4_000],
  [80_000, 20, 10_000],
  [100_000, 30, 18_000],
  [180_000, 34, 22_000],
  [Infinity, 37, 27_400],
];

export function annualIncomeTax(netTaxable: number, dependents = 0): number {
  if (!(netTaxable > 0)) return 0;
  const [, rate, deduct] = IR_BRACKETS.find(([cap]) => netTaxable <= cap)!;
  const family = 500 * Math.min(6, Math.max(0, dependents));
  return Math.max(0, round2((netTaxable * rate) / 100 - deduct - family));
}

export interface Statutory {
  cnss: number;
  amo: number;
  incomeTax: number;
  /** What the salary costs the restaurant on top of the gross. */
  employerCost: number;
}

/** Monthly deductions for a declared employee, from the monthly gross. */
export function statutoryDeductions(gross: number, dependents = 0, r: PayrollRates = DEFAULT_RATES): Statutory {
  if (!(gross > 0)) return { cnss: 0, amo: 0, incomeTax: 0, employerCost: 0 };
  const capped = Math.min(gross, r.cnssCeiling);
  const cnss = round2((capped * r.cnssEmployee) / 100);
  const amo = round2((gross * r.amoEmployee) / 100);
  const annualGross = gross * 12;
  // Frais professionnels : 35 % jusqu'à 78 000 MAD de brut annuel, sinon 25 %, plafonnés à 35 000 MAD.
  const professional = Math.min(annualGross * (annualGross <= 78_000 ? 0.35 : 0.25), 35_000);
  const netTaxable = annualGross - (cnss + amo) * 12 - professional;
  return {
    cnss,
    amo,
    incomeTax: round2(annualIncomeTax(netTaxable, dependents) / 12),
    employerCost: round2((capped * r.cnssEmployer) / 100 + (gross * r.employerUncapped) / 100),
  };
}

/**
 * Charges & salaires — pure calculation rules (tested).
 *
 * Daily profit view:
 *   Résultat du jour = Ventes − Coût matière consommée − Charges du jour − Salaires du jour
 * where monthly items (loyer, salaires mensuels…) are spread evenly over the
 * days of their month, so every day carries its fair share.
 */

import { statutoryDeductions, type PayrollRates } from "./payroll";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function daysInMonth(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/** Share of a monthly amount that belongs to one day of that month. */
export function dailyShareOfMonthly(monthlyAmount: number, day: Date): number {
  return round2(monthlyAmount / daysInMonth(day));
}

export interface PayslipInput {
  payType: "MONTHLY" | "DAILY";
  baseSalary: number; // monthly amount, or amount per day
  daysWorked?: number; // DAILY only
  bonuses?: number;
  deductions?: number;
  /** Outstanding advances for this employee. */
  openAdvances?: number;
  /** Set for an employee declared to CNSS: adds CNSS, AMO and IR. */
  declared?: { dependents: number; rates?: PayrollRates };
}

export interface Payslip {
  baseAmount: number;
  bonuses: number;
  deductions: number;
  advancesDeducted: number;
  cnss: number;
  amo: number;
  incomeTax: number;
  employerCost: number;
  netPaid: number;
  /** Advances that could not be recovered this month (carried over). */
  advancesCarriedOver: number;
}

export class PayrollError extends Error {}

export function computePayslip(i: PayslipInput): Payslip {
  if (!(i.baseSalary >= 0)) throw new PayrollError("Salaire de base invalide");
  const base = i.payType === "DAILY" ? round2(i.baseSalary * (i.daysWorked ?? 0)) : round2(i.baseSalary);
  const bonuses = round2(i.bonuses ?? 0);
  const deductions = round2(i.deductions ?? 0);
  if (bonuses < 0 || deductions < 0) throw new PayrollError("Primes et retenues doivent être positives");
  const legal = i.declared ? statutoryDeductions(base + bonuses, i.declared.dependents, i.declared.rates) : { cnss: 0, amo: 0, incomeTax: 0, employerCost: 0 };
  const beforeAdvances = Math.max(0, round2(base + bonuses - deductions - legal.cnss - legal.amo - legal.incomeTax));
  const open = round2(i.openAdvances ?? 0);
  // Never pay a negative salary: recover what is possible, carry the rest.
  const advancesDeducted = Math.min(open, beforeAdvances);
  return {
    baseAmount: base,
    bonuses,
    deductions,
    advancesDeducted,
    ...legal,
    netPaid: round2(beforeAdvances - advancesDeducted),
    advancesCarriedOver: round2(open - advancesDeducted),
  };
}

/** Monthly payroll cost that belongs to a given day (monthly staff only). */
export function dailyPayrollShare(monthlySalaries: number[], day: Date): number {
  return dailyShareOfMonthly(monthlySalaries.reduce((a, b) => a + b, 0), day);
}

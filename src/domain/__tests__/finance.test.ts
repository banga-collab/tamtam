import { describe, expect, it } from "vitest";
import { computePayslip, dailyShareOfMonthly, PayrollError } from "../finance";

describe("charges", () => {
  it("spreads a monthly rent over the days of its month", () => {
    expect(dailyShareOfMonthly(12_000, new Date(2026, 11, 18))).toBe(387.1); // 31 days
    expect(dailyShareOfMonthly(12_000, new Date(2026, 1, 10))).toBe(428.57); // 28 days
  });
});

describe("payslips", () => {
  it("monthly salary with bonus, deduction and advance", () => {
    const p = computePayslip({ payType: "MONTHLY", baseSalary: 3500, bonuses: 300, deductions: 100, openAdvances: 500 });
    expect(p).toMatchObject({ baseAmount: 3500, advancesDeducted: 500, netPaid: 3200, advancesCarriedOver: 0 });
  });
  it("daily extra paid per day worked", () => {
    expect(computePayslip({ payType: "DAILY", baseSalary: 150, daysWorked: 12 }).netPaid).toBe(1800);
  });
  it("never pays a negative salary — carries advances over", () => {
    const p = computePayslip({ payType: "DAILY", baseSalary: 150, daysWorked: 2, openAdvances: 500 });
    expect(p.netPaid).toBe(0);
    expect(p.advancesDeducted).toBe(300);
    expect(p.advancesCarriedOver).toBe(200);
  });
  it("rejects negative bonuses", () => {
    expect(() => computePayslip({ payType: "MONTHLY", baseSalary: 3000, bonuses: -1 })).toThrow(PayrollError);
  });
});

import { annualIncomeTax, statutoryDeductions } from "../payroll";

describe("retenues légales (CNSS, AMO, IR)", () => {
  it("3 800 MAD brut : CNSS 170,24, AMO 85,88, pas d'IR", () => {
    expect(statutoryDeductions(3800)).toMatchObject({ cnss: 170.24, amo: 85.88, incomeTax: 0 });
  });
  it("10 000 MAD brut : CNSS plafonnée à 6 000, IR à 30 %", () => {
    const d = statutoryDeductions(10_000);
    expect(d.cnss).toBe(268.8);
    expect(d.amo).toBe(226);
    expect(d.incomeTax).toBe(601.56);
  });
  it("les personnes à charge réduisent l'IR, jamais en dessous de zéro", () => {
    expect(statutoryDeductions(10_000, 2).incomeTax).toBe(518.23);
    expect(annualIncomeTax(41_000, 6)).toBe(0);
  });
  it("le salaire net d'un employé déclaré retire CNSS, AMO et IR avant les avances", () => {
    const slip = computePayslip({ payType: "MONTHLY", baseSalary: 3800, openAdvances: 500, declared: { dependents: 0 } });
    expect(slip.netPaid).toBe(3043.88);
    expect(slip.advancesDeducted).toBe(500);
  });
  it("un employé non déclaré n'a aucune retenue légale", () => {
    expect(computePayslip({ payType: "MONTHLY", baseSalary: 3800 })).toMatchObject({ cnss: 0, amo: 0, incomeTax: 0, netPaid: 3800 });
  });
});

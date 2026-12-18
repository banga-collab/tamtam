import type { z } from "zod";
import { formObject } from "@/lib/forms";

export type FormState = { ok: boolean; message: string; errors?: Record<string, string>; values?: Record<string, string> } | null;

/** Every field that holds a number typed by a person ("1 250,50"). */
export const NUMERIC = [
  "amount", "baseSalary", "packs", "pricePerPack", "quantity", "counted", "perPack", "minStock", "initial", "sellingPrice",
  "yieldQuantity", "wastePercent", "price", "bonuses", "deductions", "daysWorked", "leadTimeDays", "dependents", "total",
];

export const data = (form: FormData) => formObject(form, NUMERIC);

export function invalid(form: FormData, issues: z.core.$ZodIssue[]): FormState {
  const errors: Record<string, string> = {};
  for (const i of issues) errors[String(i.path[0])] ??= i.message;
  return { ok: false, message: "Vérifiez les champs signalés.", errors, values: data(form) };
}

export const refused = (form: FormData | null, message: string): FormState => ({ ok: false, message, values: form ? data(form) : undefined });

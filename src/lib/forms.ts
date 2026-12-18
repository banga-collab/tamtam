/** FormData → plain object; amounts typed "1 250,50" become "1250.50". */
export function formObject(form: FormData, numericKeys = ["amount", "baseSalary"]) {
  const o: Record<string, string> = {};
  for (const [k, v] of form) {
    const s = String(v);
    o[k] = numericKeys.includes(k) ? s.replace(/[\s\u202f\u00a0]/g, "").replace(",", ".") : s;
  }
  return o;
}

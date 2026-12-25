// A USB reader "types" the code. On a French (AZERTY) keyboard the digits come out as & é " ' ( - è _ ç à, and A as Q.
const AZERTY: Record<string, string> = { "&": "1", "é": "2", '"': "3", "'": "4", "(": "5", "-": "6", "è": "7", "_": "8", "ç": "9", "à": "0" };
export const clean = (raw: string) => {
  let c = raw.replace(/[\s\u0000-\u001f]/g, "").slice(0, 64);
  if (!/[0-9]/.test(c) && [...c].filter((ch) => ch in AZERTY).length >= 3) {
    c = [...c].map((ch) => AZERTY[ch] ?? ch).join("");
    if (/^T[PL][0-9A-FQ]{8}$/i.test(c)) c = c.slice(0, 2) + c.slice(2).replace(/q/gi, "A");
  }
  return c;
};
/** A shop barcode (8, 12 or 13 digits) ends with a check digit. False when the reader got a digit wrong. */
export const checkDigitOk = (code: string) => {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return true;
  const d = [...code].map(Number);
  const sum = d.slice(0, -1).reverse().reduce((t, n, i) => t + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[d.length - 1];
};
/**
 * The code at the end of what was typed, when letters or figures were already in the field before the reader was used.
 * `known` says whether a code belongs to the restaurant. Null when there is no code: it is just a name or a number.
 */
export const codeAtEnd = (raw: string, known: (code: string) => boolean): string | null => {
  for (let i = 0; i <= raw.length - 3; i++) {
    const c = clean(raw.slice(i));
    if (known(c)) return c;
  }
  return clean(raw).match(/(\d{13}|\d{12}|\d{8})$/)?.[0] ?? null;
};

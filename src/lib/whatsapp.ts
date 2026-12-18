/**
 * WhatsApp « click to chat »: opens WhatsApp with the message already written.
 * Nothing is sent by the software: the person checks the message and presses Send.
 */

/** Moroccan numbers: "06 61 …" or "+212 6 61 …" or "00212 …" → "2126 61 …" (digits only). */
export function waNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "212" + d.slice(1);
  d = d.replace(/\D/g, "");
  return d.length >= 9 && d.length <= 15 ? d : null;
}

export function waLink(phone: string | null | undefined, text: string): string | null {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

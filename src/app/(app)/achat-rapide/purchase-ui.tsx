"use client";

import { Minus, Plus, Search, Split, X } from "lucide-react";
import { useActionState, useEffect, useMemo, useState } from "react";
import { Toast } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { Button, Card } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import type { FormState } from "@/server/form";
import { savePurchase } from "./actions";

export interface BuyProduct {
  id: string;
  name: string;
  category: string;
  /** main stock place: what is not split stays there */
  main: string | null;
  /** kg, L or pièces */
  unit: string;
  /** stock units in one display unit (1000 for kg / L) */
  factor: number;
  /** usual price for one display unit, 0 when unknown */
  usual: number;
  /** today + shelf life, when the product has a date to follow */
  expiry: string | null;
  datable: boolean;
}

interface Line { id: string; qty: string; total: string; expiry: string; open: boolean; parts: Record<string, string>; direct: string }
interface Place { id: string; name: string }

const fold = (t: string) => t.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const num = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const money = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const chip = (on: boolean) => cn("h-12 shrink-0 rounded-full border px-4 text-[16px] font-medium", on ? "border-accent/30 bg-accent-soft font-semibold text-accent-ink" : "border-line bg-surface text-ink-2 active:bg-subtle");
const PAY = [["CASH", "Espèces"], ["CARD", "Carte"], ["TRANSFER", "Virement"], ["CHEQUE", "Chèque"]] as const;

export function QuickPurchase({ products, suppliers, places }: { products: BuyProduct[]; suppliers: { id: string; name: string }[]; places: Place[] }) {
  const [supplier, setSupplier] = useState("");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [pay, setPay] = useState<(typeof PAY)[number][0]>("CASH");
  const [state, action, pending] = useActionState<FormState, FormData>(savePurchase, null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (state?.ok) { setLines([]); setQ(""); setToast(state.message); }
  }, [state]);

  const cats = useMemo(() => [...new Set(products.map((p) => p.category))], [products]);
  const shown = products.filter((p) => (!cat || p.category === cat) && (!q || fold(p.name).includes(fold(q))));
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const add = (p: BuyProduct) => setLines((ls) => (ls.some((l) => l.id === p.id) ? ls : [...ls, { id: p.id, qty: "", total: "", expiry: p.expiry ?? "", open: false, parts: {}, direct: "" }]));
  const patch = (id: string, v: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...v } : l)));
  const step = (l: Line, d: number) => patch(l.id, { qty: String(Math.max(0, Math.round(((num(l.qty) || 0) + d) * 100) / 100)).replace(".", ",") });
  const val = (v: string) => (v.trim() === "" ? 0 : num(v));
  /** Quantity sent away from the main place, in display units; NaN when a box is not a number. */
  const placed = (l: Line) => (l.open ? Object.values(l.parts).reduce((a, v) => a + val(v), 0) + val(l.direct) : 0);
  const left = (l: Line) => Math.round(((num(l.qty) || 0) - placed(l)) * 1000) / 1000;
  const badSplit = lines.some((l) => l.open && (!Number.isFinite(placed(l)) || left(l) < 0 || Object.values(l.parts).some((v) => val(v) < 0) || val(l.direct) < 0));
  const total = lines.reduce((a, l) => a + (Number.isFinite(num(l.total)) ? num(l.total) : 0), 0);
  const payload = JSON.stringify({
    supplierId: supplier, paymentMethod: pay,
    lines: lines.map((l) => ({ productId: l.id, quantity: l.qty === "" ? "x" : String(num(l.qty) * byId.get(l.id)!.factor), total: l.total === "" ? "x" : l.total, expiryDate: l.expiry,
      split: l.open ? Object.entries(l.parts).filter(([, v]) => val(v) > 0).map(([locationId, v]) => ({ locationId, quantity: String(val(v) * byId.get(l.id)!.factor) })) : [],
      direct: l.open && val(l.direct) > 0 ? String(val(l.direct) * byId.get(l.id)!.factor) : "0" })),
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_400px]">
      <div className="min-w-0 space-y-4">
        <div role="radiogroup" aria-label="Fournisseur" className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" role="radio" aria-checked={supplier === ""} className={chip(supplier === "")} onClick={() => setSupplier("")}>Marché</button>
          {suppliers.map((s) => <button type="button" role="radio" aria-checked={supplier === s.id} key={s.id} className={chip(supplier === s.id)} onClick={() => setSupplier(s.id)}>{s.name}</button>)}
        </div>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un produit" aria-label="Chercher un produit" className={cn(inputCls, "h-12 pl-11 text-[16px]")} />
        </label>
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" className={chip(cat === "")} onClick={() => setCat("")}>Tout</button>
          {cats.map((c) => <button type="button" key={c} className={chip(cat === c)} onClick={() => setCat(c)}>{c}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {shown.map((p) => {
            const on = lines.some((l) => l.id === p.id);
            return (
              <button type="button" key={p.id} onClick={() => add(p)} aria-pressed={on}
                className={cn("flex min-h-[76px] flex-col justify-center rounded-xl border px-3.5 py-2.5 text-left", on ? "border-accent bg-accent-soft" : "border-line bg-surface active:bg-subtle")}>
                <span className="text-[16px] font-medium leading-5">{p.name}</span>
                <span className="num text-[13px] text-muted">{p.usual > 0 ? `≈ ${money(p.usual)} MAD / ${p.unit === "pièces" ? "pièce" : p.unit}` : p.unit}</span>
              </button>
            );
          })}
          {shown.length === 0 && <p className="col-span-full py-6 text-center text-[16px] text-muted">Aucun produit trouvé.</p>}
        </div>
      </div>

      <form action={action} className="lg:sticky lg:top-24 lg:self-start">
        <input type="hidden" name="payload" value={payload} />
        <Card className="overflow-hidden">
          <h2 className="border-b border-line bg-subtle/60 px-5 py-3 text-[16px] font-semibold">Achat{lines.length ? ` · ${lines.length} produit${lines.length > 1 ? "s" : ""}` : ""}</h2>
          {lines.length === 0 ? (
            <p className="px-5 py-8 text-center text-[16px] text-muted">Touchez les produits que vous venez d'acheter.</p>
          ) : (
            <ul>
              {lines.map((l) => {
                const p = byId.get(l.id)!;
                return (
                  <li key={l.id} className="border-b border-line/70 px-4 py-3 last:border-0">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-[16px] font-medium">{p.name}</span>
                      <button type="button" aria-label={`Retirer ${p.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} className="grid size-11 place-items-center rounded-full text-muted active:bg-fill"><X className="size-5" /></button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" aria-label="Moins" onClick={() => step(l, -1)} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line active:bg-subtle"><Minus className="size-5" /></button>
                      <input value={l.qty} onChange={(e) => patch(l.id, { qty: e.target.value })} inputMode="decimal" placeholder="0" aria-label={`Quantité de ${p.name} (${p.unit})`} className={cn(inputCls, "num h-12 min-w-0 text-center text-[18px]")} />
                      <button type="button" aria-label="Plus" onClick={() => step(l, 1)} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line active:bg-subtle"><Plus className="size-5" /></button>
                      <span className="w-12 shrink-0 text-[15px] text-muted">{p.unit}</span>
                    </div>
                    <label className="mt-2 flex items-center gap-2">
                      <span className="w-24 shrink-0 text-[15px] text-muted">Prix payé</span>
                      <input value={l.total} onChange={(e) => patch(l.id, { total: e.target.value })} inputMode="decimal"
                        placeholder={p.usual > 0 && num(l.qty) > 0 ? `≈ ${money(p.usual * num(l.qty))}` : "0,00"} aria-label={`Prix payé pour ${p.name}`} className={cn(inputCls, "num h-12 min-w-0 text-right text-[18px]")} />
                      <span className="w-12 shrink-0 text-[15px] text-muted">MAD</span>
                    </label>
                    {places.length > 1 && (
                      <div className="mt-2">
                        <button type="button" aria-expanded={l.open} onClick={() => patch(l.id, { open: !l.open })}
                          className={cn("flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-[15px] font-medium", l.open ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-ink-2 active:bg-subtle")}>
                          <Split className="size-4" /> {l.open ? "Ne pas répartir" : "Répartir entre les lieux"}
                        </button>
                        {l.open && (
                          <div className="mt-2 space-y-1.5 rounded-xl bg-subtle/70 p-2.5">
                            {places.filter((pl) => pl.id !== p.main).map((pl) => (
                              <label key={pl.id} className="flex items-center gap-2">
                                <span className="min-w-0 flex-1 truncate text-[15px]">{pl.name}</span>
                                <input value={l.parts[pl.id] ?? ""} onChange={(e) => patch(l.id, { parts: { ...l.parts, [pl.id]: e.target.value } })} inputMode="decimal" placeholder="0" aria-label={`${p.name} pour ${pl.name} (${p.unit})`} className={cn(inputCls, "num h-11 w-24 text-right text-[16px]")} />
                                <span className="w-12 shrink-0 text-[15px] text-muted">{p.unit}</span>
                              </label>
                            ))}
                            <label className="flex items-center gap-2">
                              <span className="min-w-0 flex-1 text-[15px]">Consommé tout de suite</span>
                              <input value={l.direct} onChange={(e) => patch(l.id, { direct: e.target.value })} inputMode="decimal" placeholder="0" aria-label={`${p.name} consommé tout de suite (${p.unit})`} className={cn(inputCls, "num h-11 w-24 text-right text-[16px]")} />
                              <span className="w-12 shrink-0 text-[15px] text-muted">{p.unit}</span>
                            </label>
                            <p role="status" className={cn("flex items-center justify-between gap-2 border-t border-line pt-2 text-[15px]", left(l) < 0 || !Number.isFinite(left(l)) ? "font-medium text-bad" : "text-ink-2")}>
                              {left(l) < 0 || !Number.isFinite(left(l))
                                ? <span>Vous répartissez plus que la quantité achetée.</span>
                                : <><span>Reste dans « {places.find((pl) => pl.id === p.main)?.name ?? "lieu principal"} »</span><b className="num">{String(left(l)).replace(".", ",")} {p.unit}</b></>}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                    {p.datable && (
                      <label className="mt-2 flex items-center gap-2">
                        <span className="w-24 shrink-0 text-[15px] text-muted">À utiliser avant</span>
                        <input type="date" value={l.expiry} onChange={(e) => patch(l.id, { expiry: e.target.value })} aria-label={`Date limite de ${p.name}`} className={cn(inputCls, "h-12 min-w-0")} />
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="space-y-3 border-t border-line px-4 py-4">
            <div role="radiogroup" aria-label="Paiement" className="grid grid-cols-4 gap-1.5">
              {PAY.map(([k, label]) => <button type="button" role="radio" aria-checked={pay === k} key={k} onClick={() => setPay(k)} className={cn(chip(pay === k), "px-1 text-[15px]")}>{label}</button>)}
            </div>
            <div className="flex items-baseline justify-between"><span className="text-[16px] text-muted">Total payé</span><span className="num text-[24px] font-semibold">{money(total)} MAD</span></div>
            {state && !state.ok && <p role="alert" className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[15px] text-bad">{state.message}</p>}
            <Button type="submit" variant="primary" disabled={pending || lines.length === 0 || badSplit} className="h-14 w-full text-[17px]">{pending ? "Enregistrement…" : "Enregistrer l'achat"}</Button>
          </div>
        </Card>
      </form>
      {toast && <Toast message={toast} tone="ok" onDone={() => setToast(null)} />}
    </div>
  );
}

"use client";

import { ArrowRight, Check, Minus, Plus, Search, X } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { quickMove } from "./actions";

export interface MoveProduct { id: string; name: string; unit: string; at: Record<string, number> }
interface Place { id: string; name: string }

const fmt = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const plain = (v: string) => v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const one = (unit: string, n: number) => (n <= 1 ? unit.replace(/s$/, "") : unit);
const step = (n: number) => <span className="grid size-9 shrink-0 place-items-center rounded-full bg-night text-[16px] font-bold text-white">{n}</span>;

export function MoveScreen({ products, places, start: startId }: { products: MoveProduct[]; places: Place[]; start?: string }) {
  const [find, setFind] = useState("");
  const [pid, setPid] = useState(products.some((p) => p.id === startId) ? startId! : "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [qty, setQty] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const prod = products.find((p) => p.id === pid) ?? null;
  const have = (placeId: string) => (prod ? Math.round(((prod.at[placeId] ?? 0)) * 1000) / 1000 : 0);
  const shown = useMemo(() => {
    const q = plain(find.trim());
    return (q ? products.filter((p) => plain(p.name).includes(q)) : products).slice(0, 60);
  }, [find, products]);

  const pick = (id: string) => {
    setPid(id); setTo(""); setQty(""); setMsg(null);
    const p = products.find((x) => x.id === id)!;
    // Only one place holds it: no need to ask where it leaves from.
    const holding = places.filter((pl) => (p.at[pl.id] ?? 0) > 0);
    setFrom(holding.length === 1 ? holding[0].id : "");
  };
  const n = Number(qty.replace(",", "."));
  const max = from ? have(from) : 0;
  const valid = !!prod && !!from && !!to && Number.isFinite(n) && n > 0 && n <= max + 1e-9;
  const bump = (d: number) => setQty(String(Math.max(0, Math.min(max, Math.round(((Number.isFinite(n) ? n : 0) + d) * 100) / 100))).replace(".", ","));
  const name = (id: string) => places.find((p) => p.id === id)?.name ?? "";

  const go = () => start(async () => {
    if (!prod) return;
    const r = await quickMove({ productId: prod.id, from, to, quantity: n });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `${fmt(n)} ${one(prod.unit, n)} de ${prod.name} : ${name(from)} → ${name(to)}.` });
    setTo(""); setQty("");
    // The save reloads this page's figures by itself: the new stock of each place shows at once.
  });

  if (places.length < 2) return <p className="rounded-2xl bg-warn-soft px-5 py-4 text-[16px] text-warn">Il faut au moins deux lieux de stockage pour déplacer un produit. Ajoutez un lieu dans la fiche d'un produit.</p>;

  return (
    <div className="max-w-[820px] space-y-3">
      {msg && <p role={msg.ok ? "status" : "alert"} className={cn("flex items-center gap-2 rounded-2xl px-5 py-4 text-[17px] font-medium", msg.ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>{msg.ok && <Check className="size-5 shrink-0" />}{msg.text}</p>}

      {/* What is already chosen, on one line. Touch a choice to change it. */}
      {prod && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-3 shadow-card">
          <button type="button" onClick={() => { setPid(""); setFrom(""); setTo(""); setQty(""); }} className="flex h-12 min-w-0 items-center gap-2 rounded-full bg-accent-soft px-4 text-[16px] font-semibold text-accent-ink active:opacity-80"><span className="truncate">{prod.name}</span><X className="size-4 shrink-0" /></button>
          {from && <>
            <ArrowRight className="size-5 shrink-0 text-muted" aria-hidden />
            <button type="button" onClick={() => { setFrom(""); setTo(""); setQty(""); }} className="flex h-12 items-center gap-2 rounded-full bg-fill px-4 text-[16px] font-semibold active:bg-fill-strong">De : {name(from)} · <span className="num">{fmt(max)} {one(prod.unit, max)}</span><X className="size-4 shrink-0" /></button>
          </>}
        </div>
      )}

      {/* 1 — the product */}
      {!prod && (
        <section className="rounded-2xl bg-surface p-4 shadow-card">
          <h2 className="mb-3 flex items-center gap-3 text-[19px] font-semibold">{step(1)} Quel produit ?</h2>
          <label className="mb-3 flex h-14 items-center gap-3 rounded-xl bg-fill px-4 focus-within:ring-2 focus-within:ring-accent/40">
            <Search className="size-5 shrink-0 text-muted" />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Chercher un produit" aria-label="Chercher un produit" className="h-full min-w-0 flex-1 bg-transparent text-[18px] outline-none placeholder:text-faint" />
          </label>
          <div className="grid max-h-[calc(100dvh-500px)] min-h-[140px] grid-cols-2 gap-2 overflow-y-auto md:grid-cols-3">
            {shown.map((p) => (
              <button type="button" key={p.id} onClick={() => pick(p.id)} className="min-h-14 rounded-xl bg-fill px-4 py-2 text-left text-[16px] font-medium active:bg-fill-strong">
                <span className="line-clamp-2">{p.name}</span>
              </button>
            ))}
            {shown.length === 0 && <p className="col-span-full py-6 text-center text-[16px] text-muted">Aucun produit avec ce nom.</p>}
          </div>
        </section>
      )}

      {/* 2 — from */}
      {prod && !from && (
        <section className="rounded-2xl bg-surface p-4 shadow-card">
          <h2 className="mb-3 flex items-center gap-3 text-[19px] font-semibold">{step(2)} D'où part-il ?</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {places.map((pl) => {
              const q = have(pl.id);
              return (
                <button type="button" key={pl.id} disabled={q <= 0} onClick={() => { setFrom(pl.id); setTo(""); setQty(""); setMsg(null); }}
                  className="min-h-[76px] rounded-xl bg-fill px-4 py-2 text-left active:bg-fill-strong disabled:opacity-40">
                  <span className="block text-[17px] font-semibold">{pl.name}</span>
                  <span className="num text-[15px] text-muted">{q > 0 ? `${fmt(q)} ${one(prod.unit, q)}` : "Rien ici"}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3 — to, and how much */}
      {prod && from && (
        <section className="rounded-2xl bg-surface p-4 shadow-card">
          <h2 className="mb-3 flex items-center gap-3 text-[19px] font-semibold">{step(3)} Où va-t-il, et combien ?</h2>
          <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-3">
            {places.filter((pl) => pl.id !== from).map((pl) => (
              <button type="button" key={pl.id} aria-pressed={to === pl.id} onClick={() => { setTo(pl.id); setMsg(null); }}
                className={cn("min-h-[76px] rounded-xl border-2 px-4 py-2 text-left", to === pl.id ? "border-accent bg-accent-soft" : "border-transparent bg-fill active:bg-fill-strong")}>
                <span className="block text-[17px] font-semibold">{pl.name}</span>
                <span className="num text-[15px] text-muted">{fmt(have(pl.id))} {one(prod.unit, have(pl.id))} déjà là</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-label="Moins" onClick={() => bump(-1)} className="grid size-16 shrink-0 place-items-center rounded-full bg-fill active:bg-fill-strong"><Minus className="size-6" /></button>
            <label className="flex h-16 w-40 items-center gap-2 rounded-xl border-2 border-line-strong px-3 focus-within:border-accent">
              <input value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9.,]/g, "").slice(0, 9))} inputMode="decimal" placeholder="0" aria-label={`Quantité en ${prod.unit}`} className="num h-full min-w-0 flex-1 bg-transparent text-right text-[26px] font-semibold outline-none" />
              <span className="text-[16px] text-muted">{prod.unit === "pièces" ? "pc" : prod.unit}</span>
            </label>
            <button type="button" aria-label="Plus" onClick={() => bump(1)} className="grid size-16 shrink-0 place-items-center rounded-full bg-fill active:bg-fill-strong"><Plus className="size-6" /></button>
            <button type="button" onClick={() => setQty(String(max).replace(".", ","))} className="h-16 rounded-full bg-fill px-6 text-[16px] font-semibold active:bg-fill-strong">Tout · {fmt(max)}</button>
          </div>
          {Number.isFinite(n) && n > max + 1e-9 && <p className="mt-2 text-[15px] text-bad">Il n'y a que {fmt(max)} {one(prod.unit, max)} dans « {name(from)} ».</p>}
          <button type="button" disabled={!valid || pending} onClick={go} className="mt-4 flex h-[68px] w-full items-center justify-center gap-3 rounded-2xl brand text-[20px] font-bold active:opacity-90 disabled:opacity-40">
            {pending ? "Un instant…" : valid ? <>Déplacer {fmt(n)} {one(prod.unit, n)} <ArrowRight className="size-6" /> {name(to)}</> : !to ? "Choisissez le lieu d'arrivée" : "Indiquez la quantité"}
          </button>
        </section>
      )}
    </div>
  );
}

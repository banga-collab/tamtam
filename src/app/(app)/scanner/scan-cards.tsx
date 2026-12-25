"use client";

import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, ChevronRight, Minus, Plus, X } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import type { ScanPlace, ScanProduct } from "./scan-ui";

/** "pièces" → "pièce" after the number 1; kg and L stay as they are. */
export const one = (unit: string) => unit.replace(/s$/, "");
export const fmt = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
/** A stock quantity in the unit people use: "12,5 kg", "1 pièce". */
export const show = (p: ScanProduct, units: number) => `${fmt(units / p.unitFactor)} ${Math.abs(units / p.unitFactor) <= 1 ? one(p.unitLabel) : p.unitLabel}`;

const Close = ({ onClick }: { onClick: () => void }) => (
  <button type="button" aria-label="Fermer" onClick={onClick} className="grid size-12 shrink-0 place-items-center rounded-full bg-fill active:bg-fill-strong"><X className="size-5" /></button>
);

/** A department was scanned: what is left in it. Touch a product to add or take some. */
export function PlaceCard({ place, products, onPick, onMove, onClose }: { place: ScanPlace; products: ScanProduct[]; onPick: (p: ScanProduct) => void; onMove: () => void; onClose: () => void }) {
  const here = products.filter((p) => Math.abs(p.at[place.id] ?? 0) > 1e-9);
  return (
    <section aria-label={place.name} className="rounded-2xl bg-surface p-4 shadow-card">
      <div className="mb-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[24px] font-bold leading-tight">{place.name}</h2>
          <p className="text-[15px] text-muted">{here.length === 0 ? "Ce département est vide." : `Il reste ${here.length} article${here.length > 1 ? "s" : ""}. Touchez-en un pour une entrée ou une sortie.`}</p>
        </div>
        {here.length > 0 && <button type="button" onClick={onMove} className="flex h-12 shrink-0 items-center gap-2 rounded-full bg-fill px-4 text-[16px] font-semibold active:bg-fill-strong"><ArrowLeftRight className="size-5" /> Déplacer</button>}
        <Close onClick={onClose} />
      </div>
      <ul className="grid max-h-[calc(100dvh-460px)] min-h-[120px] content-start gap-2 overflow-y-auto md:grid-cols-2">
        {here.map((p) => {
          const q = p.at[place.id];
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-fill px-4 py-2 text-left active:bg-fill-strong">
                <span className="line-clamp-2 min-w-0 flex-1 text-[16px] font-medium leading-tight">{p.name}</span>
                <span className={cn("num shrink-0 text-[17px] font-bold", q < 0 && "text-bad")}>{show(p, q)}</span>
                <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** An article was scanned: how much, in which department, then « Entrée » or « Sortie ». */
export function ProductCard({ product: p, places, placeId, scanUnits, qty, pending, onPlace, onQty, onScan, onSave, onClose, onQtyBlur }: {
  product: ScanProduct; places: ScanPlace[]; placeId: string; /** what one scan or one pack holds, in stock units */ scanUnits: number; qty: string; pending: boolean;
  onPlace: (id: string) => void; onQty: (v: string) => void; onScan: (code: string) => void; onSave: (mode: "IN" | "OUT", units: number) => void; onClose: () => void; onQtyBlur: () => void;
}) {
  const typed = Number(qty.replace(",", "."));
  const n = Number.isFinite(typed) && typed > 0 && typed < 100_000 ? typed : 0;
  const units = n * p.unitFactor;
  const here = p.at[placeId] ?? 0;
  const place = places.find((x) => x.id === placeId);
  const short = units > here + 1e-9;
  const step = (d: number) => onQty(String(Math.max(0, Math.round((n + d) * 1000) / 1000)).replace(".", ","));
  const big = "flex h-[76px] items-center justify-center gap-3 rounded-2xl text-[21px] font-bold text-white active:opacity-90 disabled:opacity-40";
  return (
    <section aria-label={p.name} className="rounded-2xl bg-surface p-4 shadow-card">
      <div className="mb-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[24px] font-bold leading-tight">{p.name}</h2>
          <p className="text-[15px] text-muted">En stock : <span className="num font-semibold text-ink">{show(p, p.stock)}</span> · <Link href={`/produits/${p.id}`} className="underline underline-offset-4">Voir la fiche</Link></p>
        </div>
        <Close onClick={onClose} />
      </div>

      <p className="mb-1.5 text-[15px] font-medium text-ink-2">Quel département ?</p>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {places.map((x) => (
          <button type="button" key={x.id} aria-pressed={x.id === placeId} onClick={() => onPlace(x.id)}
            className={cn("min-h-[60px] rounded-xl border-2 px-3 py-1.5 text-left", x.id === placeId ? "border-accent bg-accent-soft" : "border-transparent bg-fill active:bg-fill-strong")}>
            <span className="block truncate text-[16px] font-semibold">{x.name}</span>
            <span className="num block text-[14px] text-muted">{p.at[x.id] ? show(p, p.at[x.id]) : "Rien ici"}</span>
          </button>
        ))}
      </div>

      <p className="mb-1.5 text-[15px] font-medium text-ink-2">Quelle quantité ?</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Moins" onClick={() => step(-1)} className="grid size-16 shrink-0 place-items-center rounded-full bg-fill active:bg-fill-strong"><Minus className="size-6" /></button>
        <label className="flex h-16 w-44 items-center gap-2 rounded-xl border-2 border-line-strong px-3 focus-within:border-accent">
          <input value={qty} onChange={(e) => onQty(e.target.value.replace(/[^0-9.,]/g, ""))} onBlur={onQtyBlur} onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              // A reader used while this field is active types its code here: treat it as a scan, not as a quantity.
              const v = e.currentTarget.value;
              if (/^\d{8,}$/.test(v)) onScan(v); else e.currentTarget.blur();
            }}
            inputMode="decimal" autoComplete="off" placeholder="0" aria-label={`Quantité en ${p.unitLabel}`} className="num h-full min-w-0 flex-1 bg-transparent text-right text-[26px] font-semibold outline-none" />
          <span className="text-[16px] text-muted">{p.unitLabel === "pièces" ? "pc" : p.unitLabel}</span>
        </label>
        <button type="button" aria-label="Plus" onClick={() => step(1)} className="grid size-16 shrink-0 place-items-center rounded-full bg-fill active:bg-fill-strong"><Plus className="size-6" /></button>
        {scanUnits !== p.unitFactor && <button type="button" onClick={() => step(scanUnits / p.unitFactor)} className="h-16 rounded-full bg-fill px-5 text-[16px] font-semibold active:bg-fill-strong">+ {show(p, scanUnits)}</button>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button type="button" disabled={!n || !place || pending} onClick={() => onSave("IN", units)} className={cn(big, "bg-ok")}><ArrowDownToLine className="size-7" /> Entrée{n > 0 && <span className="num">+{show(p, units)}</span>}</button>
        <button type="button" disabled={!n || !place || short || pending} onClick={() => onSave("OUT", units)} className={cn(big, "bg-night")}><ArrowUpFromLine className="size-7" /> Sortie{n > 0 && <span className="num">−{show(p, units)}</span>}</button>
      </div>
      {n > 0 && place && short && <p className="mt-2 text-[15px] text-muted">Sortie impossible : {here > 0 ? `il ne reste que ${show(p, here)}` : "il n'y en a pas"} dans « {place.name} ».</p>}
    </section>
  );
}

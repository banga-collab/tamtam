"use client";

import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, ChevronRight, Minus, PencilLine, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { FamilyIcon, Level, PlaceIcon } from "@/components/ui/stock-visuals";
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

export const isLow = (p: ScanProduct) => p.stock <= p.min;
const REASONS = [["EXPIRED", "Périmé"], ["SPOILED", "Abîmé"], ["BROKEN", "Cassé"], ["OTHER", "Autre"]] as const;

/** Figures only. A barcode reader may type its code here: it is then a scan, never a quantity. */
function NumberField({ p, value, label, auto, onChange, onScan, codeIn, onBlur }: { p: ScanProduct; value: string; label: string; auto?: boolean; onChange: (v: string) => void; onScan: (code: string, before: string) => void; codeIn: (raw: string) => string | null; onBlur: () => void }) {
  // The field only keeps figures, but a reader can type letters: remember the raw keys, and the quantity from before them.
  const burst = useRef({ keys: "", at: 0, before: "" });
  return (
    <label className="flex h-16 min-w-0 flex-1 items-center gap-2 rounded-xl border-2 border-line-strong px-3 focus-within:border-accent sm:w-44 sm:flex-none">
      <input value={value} autoFocus={auto} onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ""))} onBlur={onBlur} onFocus={(e) => e.target.select()} onClick={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          const b = burst.current;
          if (e.key.length === 1) {
            if (e.timeStamp - b.at > 400) burst.current = { keys: e.key, at: e.timeStamp, before: value };
            else { b.keys += e.key; b.at = e.timeStamp; }
            return;
          }
          if (e.key !== "Enter") return;
          e.preventDefault();
          const code = b.keys.length >= 8 ? codeIn(b.keys) : null;
          if (code) onScan(code, b.before); else e.currentTarget.blur();
          burst.current = { keys: "", at: 0, before: "" };
        }}
        inputMode="decimal" autoComplete="off" placeholder="0" aria-label={label} className="num h-full min-w-0 flex-1 bg-transparent text-right text-[26px] font-semibold !outline-none" />
      <span className="text-[16px] text-muted">{p.unitLabel === "pièces" ? "pc" : p.unitLabel}</span>
    </label>
  );
}

/** A second step inside the card, with its way back. */
const Step = ({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) => (
  <div>
    <div className="mb-2 flex items-center gap-3">
      <p className="min-w-0 flex-1 text-[18px] font-semibold">{title}</p>
      <button type="button" onClick={onBack} className="h-12 rounded-full bg-fill px-5 text-[16px] font-semibold active:bg-fill-strong">Retour</button>
    </div>
    {children}
  </div>
);

/** A department was scanned: what is left in it. Touch a product to add or take some. */
export function PlaceCard({ place, products, onPick, onMove, onClose }: { place: ScanPlace; products: ScanProduct[]; onPick: (p: ScanProduct) => void; onMove: () => void; onClose: () => void }) {
  // What is running out comes first.
  const here = products.filter((p) => Math.abs(p.at[place.id] ?? 0) > 1e-9).sort((a, b) => Number(isLow(b)) - Number(isLow(a)));
  return (
    <section aria-label={place.name} className="rounded-2xl bg-surface p-4 shadow-card">
      <div className="mb-3 flex items-center gap-3">
        <PlaceIcon name={place.name} className="size-12" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[24px] font-bold leading-tight">{place.name}</h2>
          <p className="text-[15px] text-muted">{here.length === 0 ? "Ce département est vide." : `Il reste ${here.length} article${here.length > 1 ? "s" : ""}. Touchez-en un pour le modifier.`}</p>
        </div>
        {here.length > 0 && <button type="button" onClick={onMove} className="flex h-12 shrink-0 items-center gap-2 rounded-full bg-fill px-4 text-[16px] font-semibold active:bg-fill-strong"><ArrowLeftRight className="size-5" /> Déplacer</button>}
        <Close onClick={onClose} />
      </div>
      <ul className="grid max-h-[calc(100dvh-510px)] min-h-[120px] content-start gap-2 overflow-y-auto md:grid-cols-2">
        {here.map((p) => {
          const q = p.at[place.id];
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} className="flex min-h-16 w-full items-center gap-3 rounded-xl bg-fill px-3 py-2 text-left active:bg-fill-strong">
                <FamilyIcon name={p.family} article={p.name} />
                <span className="min-w-0 flex-1 text-[16px] font-medium leading-tight"><span className="line-clamp-2">{p.name}</span>{isLow(p) && <span className="text-[14px] font-semibold text-warn">Bientôt épuisé</span>}</span>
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
export function ProductCard({ product: p, places, placeId, scanUnits, qty, pending, codeIn, onPlace, onQty, onScan, onSave, onLoss, onFix, onClose, onQtyBlur }: {
  product: ScanProduct; places: ScanPlace[]; placeId: string; /** what one scan or one pack holds, in stock units */ scanUnits: number; qty: string; pending: boolean; /** the code a reader typed, or null when it is only a number */ codeIn: (raw: string) => string | null;
  onPlace: (id: string) => void; onQty: (v: string) => void; /** `before` = the quantity before the reader typed in the field */ onScan: (code: string, before: string) => void; onSave: (mode: "IN" | "OUT" | "MOVE", units: number, to?: string) => void; onLoss: (units: number, reason: string, why: string) => void; onFix: (units: number) => void; onClose: () => void; onQtyBlur: () => void;
}) {
  const [choosing, setChoosing] = useState(!placeId);
  const [step2, setStep2] = useState<"MOVE" | "LOSS" | "FIX" | null>(null);
  const [real, setReal] = useState("");
  const counted = real.trim() === "" ? NaN : Number(real.replace(",", "."));
  const typed = Number(qty.replace(",", "."));
  const n = Number.isFinite(typed) && typed > 0 && typed < 100_000 ? typed : 0;
  const units = n * p.unitFactor;
  const here = p.at[placeId] ?? 0;
  const place = places.find((x) => x.id === placeId);
  const short = units > here + 1e-9;
  const step = (d: number) => onQty(String(Math.max(0, Math.round((n + d) * 1000) / 1000)).replace(".", ","));
  const all = Math.floor((here / p.unitFactor) * 1000 + 1e-6) / 1000;
  const big = "flex h-[92px] flex-col items-center justify-center gap-1 rounded-2xl text-[19px] font-bold leading-tight active:opacity-90 disabled:opacity-40";
  /** What the department will hold once the button is touched. */
  const after = (v: number) => n > 0 && v >= -1e-9 && <span className="num text-[14px] font-medium opacity-90">il y aura {show(p, Math.max(0, v))}</span>;
  const small = "flex h-12 items-center justify-center gap-2 rounded-xl border border-line text-[16px] font-semibold active:bg-fill disabled:opacity-40";
  const chip = "h-16 rounded-full bg-fill px-5 text-[16px] font-semibold active:bg-fill-strong";
  return (
    <section aria-label={p.name} className="rounded-2xl bg-surface p-4 shadow-card">
      <div className="mb-3 flex items-center gap-3">
        <FamilyIcon name={p.family} article={p.name} className="size-12" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[24px] font-bold leading-tight">{p.name}</h2>
          <p className="text-[15px] text-muted">En stock : <span className="num font-semibold text-ink">{show(p, p.stock)}</span>{isLow(p) && <b className="text-warn"> · Bientôt épuisé</b>} · <Link href={`/produits/${p.id}`} className="underline underline-offset-4">Voir la fiche</Link></p>
          <Level stock={p.stock} min={p.min} max={p.max} className="mt-2 max-w-72" />
        </div>
        <Close onClick={onClose} />
      </div>

      {choosing ? (<>
      <p className="mb-1.5 text-[15px] font-medium text-ink-2">Quel département ?</p>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {places.map((x) => (
          <button type="button" key={x.id} aria-pressed={x.id === placeId} onClick={() => { onPlace(x.id); setChoosing(false); }}
            className={cn("min-h-[60px] rounded-xl border-2 px-3 py-1.5 text-left", x.id === placeId ? "border-accent bg-accent-soft" : "border-transparent bg-fill active:bg-fill-strong")}>
            <span className="block truncate text-[16px] font-semibold">{x.name}</span>
            <span className="num block text-[14px] text-muted">{p.at[x.id] ? show(p, p.at[x.id]) : "Rien ici"}</span>
          </button>
        ))}
      </div>
      </>) : (
        <button type="button" onClick={() => setChoosing(true)} className="mb-3 flex min-h-[56px] w-full items-center gap-3 rounded-xl bg-accent-soft px-4 text-left active:opacity-80">
          <span className="min-w-0 flex-1 text-[18px]"><b>{place?.name}</b> : <span className="num font-semibold">{here ? show(p, here) : "rien ici"}</span></span>
          <span className="text-[15px] font-semibold text-accent-ink">Changer</span>
        </button>
      )}

      {step2 !== "FIX" && <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex w-full items-center gap-2 sm:w-auto">
        <button type="button" aria-label="Moins" onClick={() => step(-1)} className="grid size-16 shrink-0 place-items-center rounded-full bg-fill active:bg-fill-strong"><Minus className="size-6" /></button>
        <NumberField p={p} value={qty} label={`Quantité en ${p.unitLabel}`} onChange={onQty} onScan={onScan} codeIn={codeIn} onBlur={onQtyBlur} />
        <button type="button" aria-label="Plus" onClick={() => step(1)} className="grid size-16 shrink-0 place-items-center rounded-full bg-fill active:bg-fill-strong"><Plus className="size-6" /></button>
        </div>
        {scanUnits !== p.unitFactor && <button type="button" onClick={() => step(scanUnits / p.unitFactor)} className={chip}>+ {show(p, scanUnits)}</button>}
        {all > 0 && <button type="button" onClick={() => onQty(String(all).replace(".", ","))} className={chip}>Tout : {show(p, here)}</button>}
      </div>}

      {step2 === "MOVE" && (
        <Step title={`Déplacer ${show(p, units)} vers…`} onBack={() => setStep2(null)}>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {places.filter((x) => x.id !== placeId).map((x) => (
              <button type="button" key={x.id} disabled={!n || short || pending} onClick={() => onSave("MOVE", units, x.id)} className="min-h-[72px] rounded-xl bg-accent-soft px-4 text-left text-[18px] font-semibold text-accent-ink active:opacity-80 disabled:opacity-40">{x.name}<span className="num block text-[14px] font-medium opacity-80">{p.at[x.id] ? show(p, p.at[x.id]) : "rien"} → {show(p, (p.at[x.id] ?? 0) + units)}</span></button>
            ))}
          </div>
        </Step>
      )}
      {step2 === "LOSS" && (
        <Step title={`Jeter ${show(p, units)} : pourquoi ?`} onBack={() => setStep2(null)}>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {REASONS.map(([key, why]) => (
              <button type="button" key={key} disabled={!n || short || pending} onClick={() => onLoss(units, key, why)} className="min-h-[72px] rounded-xl bg-bad-soft px-4 text-[18px] font-semibold text-bad active:opacity-80 disabled:opacity-40">{why}</button>
            ))}
          </div>
        </Step>
      )}
      {step2 === "FIX" && (
        <Step title={`Combien y en a-t-il vraiment dans « ${place?.name ?? ""} » ?`} onBack={() => setStep2(null)}>
          <div className="flex flex-wrap items-center gap-2">
            <NumberField p={p} value={real} auto label={`Quantité comptée en ${p.unitLabel}`} onChange={setReal} onScan={(code) => { setReal(""); setStep2(null); onScan(code, qty); }} codeIn={codeIn} onBlur={() => {}} />
            <button type="button" disabled={!(counted >= 0) || counted >= 100_000 || !place || pending} onClick={() => onFix(counted * p.unitFactor)} className="h-16 flex-1 basis-60 rounded-xl bg-night px-5 text-[18px] font-bold text-white active:opacity-90 disabled:opacity-40">
              {counted >= 0 ? <>Corriger : <span className="num">{show(p, here)} → {show(p, counted * p.unitFactor)}</span></> : "Tapez ce que vous comptez"}
            </button>
          </div>
        </Step>
      )}
      {!step2 && (<>
        <div className="grid grid-cols-3 gap-2.5">
          <button type="button" disabled={!n || !place || pending} onClick={() => onSave("IN", units)} className={cn(big, "bg-ok text-white")}><ArrowDownToLine className="size-7" aria-hidden /> Entrée +{show(p, units)}{after(here + units)}</button>
          <button type="button" disabled={!n || !place || short || pending} onClick={() => onSave("OUT", units)} className={cn(big, "bg-night text-white")}><ArrowUpFromLine className="size-7" aria-hidden /> Sortie −{show(p, units)}{after(here - units)}</button>
          <button type="button" disabled={!n || !place || short || pending || places.length < 2} onClick={() => setStep2("MOVE")} className={cn(big, "bg-fill")}><ArrowLeftRight className="size-7" aria-hidden /> Déplacer{n > 0 && <span className="text-[14px] font-medium opacity-80">choisir où</span>}</button>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <button type="button" disabled={!n || !place || short || pending} onClick={() => setStep2("LOSS")} className={small}><Trash2 className="size-5" aria-hidden /> Jeter</button>
          <button type="button" disabled={!place || pending} onClick={() => { setReal(""); setStep2("FIX"); }} className={small}><PencilLine className="size-5" aria-hidden /> Corriger le compte</button>
        </div>
      </>)}
      {step2 !== "FIX" && n > 0 && place && short && <p className="mt-2 text-[15px] text-muted">Pour en retirer : {here > 0 ? `il ne reste que ${show(p, here)}` : "il n'y en a pas"} dans « {place.name} ».</p>}
    </section>
  );
}

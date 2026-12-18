"use client";

import { useState } from "react";

const money = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v: string) => (v.trim() === "" ? 0 : Number(v.replace(/\s/g, "").replace(",", ".")));

/** Compare what is in the drawer with what the till expects. Nothing is saved: print the page to keep it. */
export function CashCount({ cashSales }: { cashSales: number }) {
  const [float, setFloat] = useState("");
  const [counted, setCounted] = useState("");
  const expected = cashSales + num(float);
  const gap = counted.trim() === "" || !Number.isFinite(num(counted)) ? null : Math.round((num(counted) - expected) * 100) / 100;
  const field = "num h-14 w-36 rounded-xl border border-line bg-surface px-3 text-right text-[20px] outline-none focus:border-accent print:border-0";
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <h2 className="mb-3 text-[17px] font-semibold">Compter le tiroir</h2>
      <div className="space-y-3 text-[16px]">
        <label className="flex items-center justify-between gap-3"><span>Fond de caisse du matin</span><input value={float} onChange={(e) => setFloat(e.target.value)} inputMode="decimal" placeholder="0" className={field} /></label>
        <p className="flex items-center justify-between gap-3"><span>Ventes en espèces</span><span className="num pr-3 text-[20px]">{money(cashSales)}</span></p>
        <p className="flex items-center justify-between gap-3 border-t border-line pt-3 font-medium"><span>Le tiroir doit contenir</span><span className="num pr-3 text-[20px]">{money(expected)}</span></p>
        <label className="flex items-center justify-between gap-3"><span>Espèces comptées</span><input value={counted} onChange={(e) => setCounted(e.target.value)} inputMode="decimal" placeholder="0" className={field} /></label>
        {gap !== null && (
          <p role="status" className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-[18px] font-semibold ${gap === 0 ? "bg-ok-soft text-ok" : gap < 0 ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"}`}>
            <span>{gap === 0 ? "Le compte est bon" : gap < 0 ? "Il manque" : "En trop"}</span>{gap !== 0 && <span className="num">{money(Math.abs(gap))} MAD</span>}
          </p>
        )}
      </div>
    </div>
  );
}

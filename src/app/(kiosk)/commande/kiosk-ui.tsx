"use client";

import { ArrowLeft, Delete, Minus, Plus, ShoppingBag, UtensilsCrossed, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { placeOrder } from "./actions";

export interface KioskItem { id: string; name: string; category: string; price: number; description: string | null; photo: string | null }

type Step = "welcome" | "table" | "menu" | "sent";

const GOLD = "#c9a45c";
const money = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const serif = "font-[Georgia,'Times_New_Roman',serif]";
/** Back to the welcome screen when nobody touches the tablet for this long. */
const IDLE_MS = 120_000;

export function KioskMenu({ items }: { items: KioskItem[] }) {
  const cats = useMemo(() => [...new Set(items.map((i) => i.category))], [items]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const [step, setStep] = useState<Step>("welcome");
  const [orderType, setOrderType] = useState<"SUR_PLACE" | "EMPORTER">("SUR_PLACE");
  const [table, setTable] = useState("");
  const [cat, setCat] = useState(cats[0] ?? "");
  const [cart, setCart] = useState<Map<string, number>>(new Map());
  const [cartOpen, setCartOpen] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [touched, setTouched] = useState(0);

  const lines = [...cart].map(([id, q]) => ({ item: byId.get(id)!, q })).filter((l) => l.item);
  const total = lines.reduce((a, l) => a + l.item.price * l.q, 0);
  const count = lines.reduce((a, l) => a + l.q, 0);
  const add = (id: string, d: number) => setCart((c) => {
    const n = new Map(c);
    const q = Math.min(20, (n.get(id) ?? 0) + d);
    if (q <= 0) n.delete(id); else n.set(id, q);
    return n;
  });
  const reset = () => { setStep("welcome"); setCart(new Map()); setTable(""); setCartOpen(false); setError(null); setSent(null); setCat(cats[0] ?? ""); };

  // Leave the tablet clean for the next customer.
  useEffect(() => {
    if (step === "welcome") return;
    const t = setTimeout(reset, step === "sent" ? 15_000 : IDLE_MS);
    return () => clearTimeout(t);
  }, [step, touched]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = () => start(async () => {
    setError(null);
    const r = await placeOrder({ orderType, tableLabel: table || undefined, lines: lines.map((l) => ({ menuItemId: l.item.id, quantity: l.q })) });
    if (r.ok) { setSent(r.number); setStep("sent"); setCartOpen(false); } else setError(r.message);
  });

  const big = "rounded-2xl border text-[22px] font-medium active:scale-[0.98] transition-transform";

  return (
    <div className="flex h-full flex-col" onPointerDown={() => setTouched((n) => n + 1)}>
      {step === "welcome" && (
        <div className="flex h-full flex-col items-center justify-center gap-10 p-8 text-center">
          <Image src="/logo-tamtam.png" alt="Tam-Tam Brunch & Food" width={320} height={320} priority className="size-[min(52vw,46dvh,340px)] rounded-full" />
          <div>
            <p className={cn(serif, "text-[34px] leading-tight")} style={{ color: GOLD }}>Bienvenue</p>
            <p className="mt-1 text-[18px] text-[#f3ead8]/70">Commandez ici, payez au comptoir</p>
          </div>
          <div className="grid w-full max-w-[560px] grid-cols-2 gap-4">
            <button type="button" onClick={() => { setOrderType("SUR_PLACE"); setStep("table"); }} className={cn(big, "flex h-36 flex-col items-center justify-center gap-3 border-[#c9a45c]/60 bg-[#171613]")}>
              <UtensilsCrossed className="size-9" style={{ color: GOLD }} /> Sur place
            </button>
            <button type="button" onClick={() => { setOrderType("EMPORTER"); setTable(""); setStep("menu"); }} className={cn(big, "flex h-36 flex-col items-center justify-center gap-3 border-[#c9a45c]/60 bg-[#171613]")}>
              <ShoppingBag className="size-9" style={{ color: GOLD }} /> À emporter
            </button>
          </div>
        </div>
      )}

      {step === "table" && (
        <div className="flex h-full flex-col items-center justify-center gap-6 p-6">
          <p className={cn(serif, "text-[30px]")} style={{ color: GOLD }}>Numéro de votre table</p>
          <div className="flex h-20 w-64 items-center justify-center rounded-2xl border border-[#c9a45c]/60 bg-[#171613] text-[44px] font-semibold tabular-nums">{table || <span className="text-[#f3ead8]/30">—</span>}</div>
          <div className="grid w-full max-w-[340px] grid-cols-3 gap-3">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => (
              <button type="button" key={k} onClick={() => setTable((t) => (t.length < 3 ? t + k : t))} className="h-20 rounded-2xl border border-[#2e2a22] bg-[#171613] text-[30px] active:bg-[#25221c]">{k}</button>
            ))}
            <button type="button" aria-label="Effacer" onClick={() => setTable((t) => t.slice(0, -1))} className="grid h-20 place-items-center rounded-2xl border border-[#2e2a22] bg-[#171613] active:bg-[#25221c]"><Delete className="size-8" /></button>
            <button type="button" onClick={() => setTable((t) => (t.length < 3 ? t + "0" : t))} className="h-20 rounded-2xl border border-[#2e2a22] bg-[#171613] text-[30px] active:bg-[#25221c]">0</button>
            <button type="button" aria-label="Retour" onClick={reset} className="grid h-20 place-items-center rounded-2xl border border-[#2e2a22] bg-[#171613] active:bg-[#25221c]"><ArrowLeft className="size-8" /></button>
          </div>
          <div className="grid w-full max-w-[340px] gap-3">
            <button type="button" disabled={!table} onClick={() => setStep("menu")} className="h-16 rounded-2xl text-[21px] font-semibold text-[#0b0b0a] disabled:opacity-40" style={{ background: GOLD }}>Voir le menu</button>
            <button type="button" onClick={() => { setTable(""); setStep("menu"); }} className="h-12 text-[16px] text-[#f3ead8]/70 underline-offset-4 active:underline">Je ne connais pas le numéro</button>
          </div>
        </div>
      )}

      {step === "menu" && (
        <>
          <header className="flex shrink-0 items-center gap-3 border-b border-[#2e2a22] px-4 py-3">
            <button type="button" aria-label="Recommencer" onClick={reset} className="grid size-12 place-items-center rounded-xl border border-[#2e2a22] active:bg-[#25221c]"><ArrowLeft className="size-6" /></button>
            <Image src="/logo-tamtam.png" alt="" width={56} height={56} className="size-14 rounded-full" />
            <div className="min-w-0 flex-1">
              <p className={cn(serif, "truncate text-[22px] leading-tight")} style={{ color: GOLD }}>Tam-Tam</p>
              <p className="truncate text-[14px] text-[#f3ead8]/60">{orderType === "EMPORTER" ? "À emporter" : table ? `Sur place · Table ${table}` : "Sur place"}</p>
            </div>
          </header>
          <nav className="flex shrink-0 gap-2 overflow-x-auto px-4 py-3" role="tablist" aria-label="Catégories">
            {cats.map((c) => (
              <button type="button" role="tab" aria-selected={cat === c} key={c} onClick={() => setCat(c)}
                className={cn("h-14 shrink-0 rounded-full border px-6 text-[17px] font-medium", cat === c ? "border-transparent text-[#0b0b0a]" : "border-[#2e2a22] bg-[#171613] text-[#f3ead8]/85")}
                style={cat === c ? { background: GOLD } : undefined}>{c}</button>
            ))}
          </nav>
          <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-32">
            <h2 className={cn(serif, "mb-3 mt-1 text-[26px]")} style={{ color: GOLD }}>{cat}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {items.filter((i) => i.category === cat).map((i, _n, list) => {
                const catHasPhotos = list.some((x) => x.photo);
                const q = cart.get(i.id) ?? 0;
                return (
                  <button type="button" key={i.id} onClick={() => add(i.id, 1)}
                    className={cn("relative flex flex-col overflow-hidden rounded-2xl border text-left active:scale-[0.98] transition-transform", q ? "border-[#c9a45c] bg-[#221e16]" : "border-[#2e2a22] bg-[#171613]")}>
                    {i.photo ? <img src={i.photo} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                      : catHasPhotos && <span className="grid aspect-[4/3] w-full place-items-center bg-[#100f0c]"><img src="/logo-tamtam.png" alt="" className="size-20 rounded-full opacity-40" /></span>}
                    <span className="flex min-h-[132px] flex-1 flex-col justify-between gap-2 p-4">
                    <span>
                      <span className="block pr-9 text-[19px] font-medium leading-6">{i.name}</span>
                      {i.description && <span className="mt-1 line-clamp-2 block text-[14.5px] leading-5 text-[#f3ead8]/60">{i.description}</span>}
                    </span>
                    <span className="flex items-end justify-between">
                      <span className="text-[19px] font-semibold tabular-nums" style={{ color: GOLD }}>{money(i.price)} <span className="text-[14px]">MAD</span></span>
                      <span className="grid size-10 place-items-center rounded-full border border-[#c9a45c]/60"><Plus className="size-5" style={{ color: GOLD }} /></span>
                    </span>
                    </span>
                    {q > 0 && <span className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-[16px] font-bold text-[#0b0b0a]" style={{ background: GOLD }}>{q}</span>}
                  </button>
                );
              })}
            </div>
            {items.length === 0 && <p className="py-20 text-center text-[18px] text-[#f3ead8]/60">Le menu n'est pas encore disponible.</p>}
          </main>
          <div className="fixed inset-x-0 bottom-0 border-t border-[#2e2a22] bg-[#0b0b0a]/95 p-4 backdrop-blur">
            <button type="button" disabled={count === 0} onClick={() => setCartOpen(true)}
              className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between rounded-2xl px-6 text-[20px] font-semibold text-[#0b0b0a] disabled:opacity-35" style={{ background: GOLD }}>
              <span>Ma commande{count > 0 ? ` · ${count} article${count > 1 ? "s" : ""}` : ""}</span>
              <span className="tabular-nums">{money(total)} MAD</span>
            </button>
          </div>
        </>
      )}

      {cartOpen && step === "menu" && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center" role="dialog" aria-modal aria-label="Ma commande">
          <div className="flex max-h-[92dvh] w-full max-w-[620px] flex-col rounded-t-3xl border border-[#2e2a22] bg-[#12110e] md:rounded-3xl">
            <div className="flex items-center justify-between border-b border-[#2e2a22] px-5 py-4">
              <p className={cn(serif, "text-[26px]")} style={{ color: GOLD }}>Ma commande</p>
              <button type="button" aria-label="Fermer" onClick={() => setCartOpen(false)} className="grid size-12 place-items-center rounded-xl border border-[#2e2a22] active:bg-[#25221c]"><X className="size-6" /></button>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto px-5">
              {lines.map(({ item, q }) => (
                <li key={item.id} className="flex items-center gap-3 border-b border-[#2e2a22]/70 py-3 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[18px] font-medium">{item.name}</p>
                    <p className="text-[15px] tabular-nums text-[#f3ead8]/60">{money(item.price)} MAD</p>
                  </div>
                  <button type="button" aria-label={`Un ${item.name} de moins`} onClick={() => add(item.id, -1)} className="grid size-14 place-items-center rounded-xl border border-[#2e2a22] active:bg-[#25221c]">{q === 1 ? <X className="size-6" /> : <Minus className="size-6" />}</button>
                  <span className="w-8 text-center text-[22px] font-semibold tabular-nums">{q}</span>
                  <button type="button" aria-label={`Un ${item.name} de plus`} onClick={() => add(item.id, 1)} className="grid size-14 place-items-center rounded-xl border border-[#2e2a22] active:bg-[#25221c]"><Plus className="size-6" /></button>
                </li>
              ))}
            </ul>
            <div className="space-y-3 border-t border-[#2e2a22] p-5">
              <p className="flex items-baseline justify-between text-[20px]"><span className="text-[#f3ead8]/70">Total</span><span className="text-[32px] font-semibold tabular-nums" style={{ color: GOLD }}>{money(total)} MAD</span></p>
              {error && <p role="alert" className="rounded-xl bg-red-950/70 px-4 py-3 text-[16px] text-red-200">{error}</p>}
              <button type="button" disabled={pending || count === 0} onClick={send} className="h-[72px] w-full rounded-2xl text-[22px] font-semibold text-[#0b0b0a] disabled:opacity-40" style={{ background: GOLD }}>
                {pending ? "Envoi…" : "Envoyer la commande"}
              </button>
              <p className="text-center text-[15px] text-[#f3ead8]/60">Vous payez au comptoir.</p>
            </div>
          </div>
        </div>
      )}

      {step === "sent" && (
        <div className="flex h-full flex-col items-center justify-center gap-6 p-8 text-center" role="status">
          <Image src="/logo-tamtam.png" alt="" width={180} height={180} className="size-44 rounded-full" />
          <p className={cn(serif, "text-[34px]")} style={{ color: GOLD }}>Merci !</p>
          <p className="text-[22px]">Votre commande <span className="font-semibold">n° {sent}</span> est envoyée.</p>
          <p className="text-[18px] text-[#f3ead8]/70">Présentez-vous au comptoir pour payer{orderType === "SUR_PLACE" && table ? `, nous vous servons à la table ${table}` : ""}.</p>
          <button type="button" onClick={reset} className="mt-4 h-16 w-full max-w-[360px] rounded-2xl text-[20px] font-semibold text-[#0b0b0a]" style={{ background: GOLD }}>Nouvelle commande</button>
        </div>
      )}
    </div>
  );
}

"use client";

import { Delete, Minus, Percent, Plus, Printer, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { checkout, pendingOrders, rejectOrder, type PendingOrder, type Ticket } from "./actions";

export interface PosItem { id: string; name: string; category: string; price: number }

const money = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const chip = (on: boolean) => cn("h-14 shrink-0 rounded-xl border px-5 text-[16px] font-medium select-none", on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink-2 active:bg-subtle");
const newId = () => crypto.randomUUID();

/** The printed ticket. Hidden on screen, alone on paper. */
function Receipt({ t, restaurant }: { t: Ticket; restaurant: string }) {
  const at = new Date(t.at);
  return (
    <div className="hidden print:block print:p-2 print:text-[12px] print:leading-5 print:text-black" style={{ width: "72mm" }}>
      <p className="text-center text-[15px] font-semibold">{restaurant}</p>
      <p className="text-center">Ticket n° {t.number ?? "—"} · {at.toLocaleDateString("fr-FR")} {at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</p>
      <p className="text-center">{t.orderType === "EMPORTER" ? "À emporter" : "Sur place"}{t.tableLabel ? ` · Table ${t.tableLabel}` : ""}</p>
      <hr className="my-1 border-dashed border-black" />
      {t.lines.map((l, i) => (
        <p key={i} className="flex justify-between gap-2"><span>{l.quantity} × {l.name}</span><span>{money(l.quantity * l.unitPrice)}</span></p>
      ))}
      <hr className="my-1 border-dashed border-black" />
      {t.discount > 0 && (
        <>
          <p className="flex justify-between"><span>Sous-total</span><span>{money(t.total + t.discount)}</span></p>
          <p className="flex justify-between"><span>Remise{t.discountLabel && t.discountLabel !== "Montant" ? ` ${t.discountLabel}` : ""}</span><span>−{money(t.discount)}</span></p>
        </>
      )}
      <p className="flex justify-between text-[15px] font-semibold"><span>TOTAL</span><span>{money(t.total)} MAD</span></p>
      <p className="flex justify-between"><span>{t.paymentMethod === "CARD" ? "Carte" : "Espèces"}</span><span>{money(t.received ?? t.total)}</span></p>
      {t.change !== null && t.change > 0 && <p className="flex justify-between"><span>Rendu</span><span>{money(t.change)}</span></p>}
      <p className="mt-2 text-center">Merci de votre visite</p>
    </div>
  );
}

function ding() {
  try {
    const ctx = new AudioContext();
    [0, 0.18].forEach((d, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = i ? 1320 : 880;
      o.connect(ctx.destination);
      o.start(ctx.currentTime + d);
      o.stop(ctx.currentTime + d + 0.14);
    });
  } catch { /* no sound */ }
}

export function PosScreen({ items, restaurant }: { items: PosItem[]; restaurant: string }) {
  const cats = useMemo(() => [...new Set(items.map((i) => i.category))], [items]);
  const [cat, setCat] = useState(cats[0] ?? "");
  const [cart, setCart] = useState<Map<string, number>>(new Map());
  const [orderType, setOrderType] = useState<"SUR_PLACE" | "EMPORTER">("SUR_PLACE");
  const [table, setTable] = useState("");
  const [paying, setPaying] = useState(false);
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH");
  const [received, setReceived] = useState("");
  const [clientId, setClientId] = useState(newId);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Ticket | null>(null);
  const [pending, start] = useTransition();
  // Tablet orders: asked every 4 seconds, with a sound when a new one arrives.
  const [orders, setOrders] = useState<PendingOrder[]>([]);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [openOrder, setOpenOrder] = useState<PendingOrder | null>(null);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const list = await pendingOrders();
        if (!alive) return;
        const fresh = seen.current ? list.filter((o) => !seen.current!.has(o.id)) : [];
        seen.current = new Set(list.map((o) => o.id));
        setOrders(list);
        if (fresh.length) ding();
      } catch { /* offline for a moment: try again next tick */ }
    };
    tick();
    const t = setInterval(tick, 4000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const takeOrder = (o: PendingOrder) => {
    const c = new Map<string, number>();
    for (const l of o.lines) if (byIdRef.current.has(l.menuItemId)) c.set(l.menuItemId, (c.get(l.menuItemId) ?? 0) + l.quantity);
    setCart(c); setDisc(null);
    setOrderType(o.orderType === "EMPORTER" ? "EMPORTER" : "SUR_PLACE");
    setTable(o.tableLabel ?? "");
    setOrderId(o.id); setOpenOrder(null); setReceived(""); setMethod("CASH"); setError(null); setPaying(true);
  };
  const [disc, setDisc] = useState<{ kind: "PERCENT" | "AMOUNT"; value: number } | null>(null);
  const [discOpen, setDiscOpen] = useState(false);
  const [discKind, setDiscKind] = useState<"PERCENT" | "AMOUNT">("PERCENT");
  const [discText, setDiscText] = useState("");

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  const lines = [...cart].map(([id, q]) => ({ item: byId.get(id)!, q })).filter((l) => l.item);
  const gross = lines.reduce((a, l) => a + l.item.price * l.q, 0);
  const discount = !disc ? 0 : Math.min(gross, disc.kind === "PERCENT" ? Math.round(gross * disc.value) / 100 : disc.value);
  const total = Math.round((gross - discount) * 100) / 100;
  const discTyped = discText === "" ? null : Number(discText.replace(",", "."));
  const discOk = discTyped !== null && discTyped > 0 && (discKind === "PERCENT" ? discTyped <= 100 : discTyped <= gross);
  const typeKey = (v: string, k: string) => k === "back" ? v.slice(0, -1) : k === "," ? (v.includes(",") ? v : (v || "0") + ",") : v.length >= 9 ? v : v + k;
  const count = lines.reduce((a, l) => a + l.q, 0);
  const add = (id: string, d: number) => setCart((c) => {
    const n = new Map(c);
    const q = (n.get(id) ?? 0) + d;
    if (q <= 0) n.delete(id); else n.set(id, Math.min(999, q));
    return n;
  });
  const got = received === "" ? null : Number(received.replace(",", "."));
  const change = got === null ? null : Math.round((got - total) * 100) / 100;
  const canPay = method === "CARD" || got === null || (change !== null && change >= 0);

  const reset = () => { setCart(new Map()); setDisc(null); setOrderId(null); setTable(""); setReceived(""); setMethod("CASH"); setOrderType("SUR_PLACE"); setPaying(false); setError(null); setDone(null); setClientId(newId()); };
  const pay = () => start(async () => {
    setError(null);
    const r = await checkout({
      clientId, orderId: orderId ?? undefined, discount: disc && discount > 0 ? disc : undefined, paymentMethod: method, orderType, tableLabel: table || undefined, received: method === "CASH" && got !== null ? got : undefined,
      lines: lines.map((l) => ({ menuItemId: l.item.id, quantity: l.q })),
    });
    if (r.ok) { setDone(r.ticket); if (orderId) setOrders((os) => os.filter((o) => o.id !== orderId)); } else setError(r.message);
  });
  const key = (k: string) => setReceived((v) => typeKey(v, k));
  // Banknotes that cover the total, to tap instead of typing.
  const notes = [20, 50, 100, 200].filter((n) => n >= total).slice(0, 3);
  const padKey = "grid h-16 place-items-center rounded-xl border border-line bg-surface text-[24px] font-medium active:bg-subtle select-none";

  if (done) {
    return (
      <>
        <div className="grid h-full place-items-center p-6 print:hidden">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-pop" role="status">
            <p className="text-[15px] text-muted">Ticket n° {done.number} enregistré</p>
            <p className="num mt-1 text-[40px] font-semibold leading-tight">{money(done.total)} MAD</p>
            {done.discount > 0 && <p className="text-[15px] text-muted">Remise de <span className="num">{money(done.discount)} MAD</span> comprise</p>}
            {done.change !== null && done.change > 0 && <p className="mt-3 rounded-xl bg-accent-soft py-3 text-[22px] font-semibold text-accent">À rendre : <span className="num">{money(done.change)} MAD</span></p>}
            <div className="mt-6 grid gap-3">
              <button type="button" onClick={reset} className="h-16 rounded-xl bg-accent text-[19px] font-semibold text-white active:opacity-90">Nouvelle vente</button>
              <button type="button" onClick={() => window.print()} className="flex h-14 items-center justify-center gap-2 rounded-xl border border-line text-[16px] font-medium active:bg-subtle"><Printer className="size-5" /> Imprimer le ticket</button>
            </div>
          </div>
        </div>
        <Receipt t={done} restaurant={restaurant} />
      </>
    );
  }

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-1">
      {/* Menu */}
      <section className="flex min-h-0 min-w-0 flex-col p-3">
        {orders.length > 0 && (
          <div className="mb-3 shrink-0 rounded-2xl border-2 border-accent bg-accent-soft p-2.5" aria-live="polite">
            <p className="mb-2 px-1 text-[15px] font-semibold text-accent">{orders.length === 1 ? "1 commande de la tablette" : `${orders.length} commandes de la tablette`}</p>
            <div className="flex gap-2 overflow-x-auto">
              {orders.map((o) => (
                <button type="button" key={o.id} onClick={() => setOpenOrder(o)} className="flex h-16 shrink-0 flex-col justify-center rounded-xl border border-accent/40 bg-surface px-4 text-left active:bg-subtle">
                  <span className="text-[16px] font-semibold">n° {o.number} · {o.orderType === "EMPORTER" ? "À emporter" : o.tableLabel ? `Table ${o.tableLabel}` : "Sur place"}</span>
                  <span className="num text-[14px] text-muted">{money(o.total)} MAD · {new Date(o.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex shrink-0 gap-2 overflow-x-auto pb-3" role="tablist" aria-label="Familles">
          {cats.map((c) => <button type="button" role="tab" aria-selected={cat === c} key={c} className={chip(cat === c)} onClick={() => setCat(c)}>{c}</button>)}
        </div>
        <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2.5 overflow-y-auto pb-2 sm:grid-cols-3 xl:grid-cols-4">
          {items.filter((i) => i.category === cat).map((i) => {
            const q = cart.get(i.id) ?? 0;
            return (
              <button type="button" key={i.id} onClick={() => add(i.id, 1)}
                className={cn("relative flex min-h-[104px] flex-col justify-between rounded-2xl border p-3.5 text-left select-none active:scale-[0.98]", q ? "border-accent bg-accent-soft" : "border-line bg-surface active:bg-subtle")}>
                <span className="pr-8 text-[17px] font-medium leading-5">{i.name}</span>
                <span className="num text-[16px] font-semibold text-ink-2">{money(i.price)}</span>
                {q > 0 && <span className="num absolute right-2.5 top-2.5 grid size-8 place-items-center rounded-full bg-accent text-[15px] font-semibold text-white">{q}</span>}
              </button>
            );
          })}
          {items.length === 0 && <p className="col-span-full py-10 text-center text-[16px] text-muted">Aucun article à la carte. Ajoutez vos plats dans « Recettes et menu ».</p>}
        </div>
      </section>

      {/* Ticket */}
      <aside className="flex max-h-[46dvh] min-h-0 min-w-0 flex-col border-t border-line bg-surface lg:max-h-none lg:border-l lg:border-t-0" aria-label="Ticket">
        <div className="flex shrink-0 items-center gap-2 border-b border-line p-3">
          <div role="radiogroup" aria-label="Type de commande" className="grid flex-1 grid-cols-2 gap-1.5">
            {([["SUR_PLACE", "Sur place"], ["EMPORTER", "À emporter"]] as const).map(([k, label]) => (
              <button type="button" role="radio" aria-checked={orderType === k} key={k} onClick={() => setOrderType(k)} className={cn(chip(orderType === k), "h-12 px-2 text-[15px]")}>{label}</button>
            ))}
          </div>
          {orderType === "SUR_PLACE" && <input value={table} onChange={(e) => setTable(e.target.value.slice(0, 20))} inputMode="numeric" placeholder="Table" aria-label="Numéro de table" className="h-12 w-20 rounded-xl border border-line bg-surface text-center text-[17px] outline-none focus:border-accent" />}
          <button type="button" aria-label="Vider le ticket" disabled={lines.length === 0} onClick={() => { setCart(new Map()); setDisc(null); }} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line text-muted active:bg-subtle disabled:opacity-40"><Trash2 className="size-5" /></button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {lines.length === 0 && <li className="px-5 py-10 text-center text-[16px] text-muted">Touchez un article pour commencer.</li>}
          {lines.map(({ item, q }) => (
            <li key={item.id} className="flex items-center gap-2 border-b border-line/70 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[16px] font-medium">{item.name}</div>
                <div className="num text-[13.5px] text-muted">{money(item.price)} × {q}</div>
              </div>
              <button type="button" aria-label={`Un ${item.name} de moins`} onClick={() => add(item.id, -1)} className="grid size-12 place-items-center rounded-xl border border-line active:bg-subtle">{q === 1 ? <X className="size-5" /> : <Minus className="size-5" />}</button>
              <span className="num w-8 text-center text-[18px] font-semibold">{q}</span>
              <button type="button" aria-label={`Un ${item.name} de plus`} onClick={() => add(item.id, 1)} className="grid size-12 place-items-center rounded-xl border border-line active:bg-subtle"><Plus className="size-5" /></button>
              <span className="num w-20 text-right text-[16px] font-semibold">{money(item.price * q)}</span>
            </li>
          ))}
        </ul>
        <div className="shrink-0 space-y-3 border-t border-line p-3">
          <div className="flex items-center gap-2">
            <button type="button" disabled={lines.length === 0} onClick={() => { setDiscKind(disc?.kind ?? "PERCENT"); setDiscText(""); setDiscOpen(true); }}
              className={cn("flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border text-[15px] font-medium disabled:opacity-40", discount > 0 ? "border-warn/40 bg-warn-soft text-warn" : "border-line active:bg-subtle")}>
              <Percent className="size-4.5" />
              {discount > 0 ? <span>Remise{disc!.kind === "PERCENT" ? ` ${disc!.value === 100 ? "offert" : `${String(disc!.value).replace(".", ",")} %`}` : ""} · <span className="num">−{money(discount)}</span></span> : "Remise"}
            </button>
            {discount > 0 && <button type="button" aria-label="Retirer la remise" onClick={() => setDisc(null)} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line active:bg-subtle"><X className="size-5" /></button>}
          </div>
          <div className="flex items-baseline justify-between px-1"><span className="text-[16px] text-muted">{count} article{count > 1 ? "s" : ""}</span><span className="num text-[32px] font-semibold leading-none">{money(total)} <span className="text-[18px]">MAD</span></span></div>
          <button type="button" disabled={lines.length === 0} onClick={() => { setPaying(true); setError(null); }} className="h-16 w-full rounded-xl bg-accent text-[20px] font-semibold text-white active:opacity-90 disabled:opacity-40">Encaisser</button>
        </div>
      </aside>

      {/* Tablet order */}
      {openOrder && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/30 p-3" role="dialog" aria-modal aria-label="Commande de la tablette">
          <div className="max-h-full w-full max-w-[460px] overflow-y-auto rounded-2xl border border-line bg-canvas p-4 shadow-pop">
            <div className="mb-3 flex items-start justify-between">
              <div>
                <p className="text-[14px] text-muted">Commande de la tablette</p>
                <p className="text-[24px] font-semibold">n° {openOrder.number} · {openOrder.orderType === "EMPORTER" ? "À emporter" : openOrder.tableLabel ? `Table ${openOrder.tableLabel}` : "Sur place"}</p>
              </div>
              <button type="button" aria-label="Fermer" onClick={() => setOpenOrder(null)} className="grid size-12 place-items-center rounded-xl border border-line bg-surface active:bg-subtle"><X className="size-5" /></button>
            </div>
            <ul className="mb-3 rounded-xl border border-line bg-surface">
              {openOrder.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-3 border-b border-line/70 px-4 py-2.5 text-[16px] last:border-0">
                  <span><span className="num font-semibold">{l.quantity} ×</span> {l.name}{!byId.has(l.menuItemId) && <span className="text-bad"> (plus à la carte)</span>}</span>
                  <span className="num">{money(l.quantity * l.unitPrice)}</span>
                </li>
              ))}
            </ul>
            <p className="mb-3 flex items-baseline justify-between px-1"><span className="text-muted">Total</span><span className="num text-[28px] font-semibold">{money(openOrder.total)} MAD</span></p>
            <div className="grid grid-cols-[1fr_2fr] gap-2">
              <button type="button" onClick={() => { const o = openOrder; if (!confirm("Refuser cette commande ?")) return; start(async () => { const r = await rejectOrder(o.id); if (r?.ok) { setOrders((os) => os.filter((x) => x.id !== o.id)); setOpenOrder(null); } }); }} className="h-16 rounded-xl border border-line bg-surface text-[17px] font-medium text-bad active:bg-subtle">Refuser</button>
              <button type="button" onClick={() => takeOrder(openOrder)} className="h-16 rounded-xl bg-accent text-[19px] font-semibold text-white active:opacity-90">Encaisser</button>
            </div>
          </div>
        </div>
      )}

      {/* Discount */}
      {discOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/30 p-3" role="dialog" aria-modal aria-label="Remise">
          <div className="max-h-full w-full max-w-[460px] overflow-y-auto rounded-2xl border border-line bg-canvas p-4 shadow-pop">
            <div className="mb-3 flex items-center justify-between">
              <div><p className="text-[14px] text-muted">Remise sur le ticket</p><p className="num text-[22px] font-semibold leading-tight">Sous-total {money(gross)} MAD</p></div>
              <button type="button" aria-label="Fermer" onClick={() => setDiscOpen(false)} className="grid size-12 place-items-center rounded-xl border border-line bg-surface active:bg-subtle"><X className="size-5" /></button>
            </div>
            <div className="mb-3 grid grid-cols-3 gap-2">
              {[5, 10, 15, 20, 50].map((p) => <button type="button" key={p} onClick={() => { setDisc({ kind: "PERCENT", value: p }); setDiscOpen(false); }} className={chip(disc?.kind === "PERCENT" && disc.value === p)}>{p} %</button>)}
              <button type="button" onClick={() => { setDisc({ kind: "PERCENT", value: 100 }); setDiscOpen(false); }} className={chip(disc?.kind === "PERCENT" && disc.value === 100)}>Offert</button>
            </div>
            <p className="mb-2 text-[14px] text-muted">Ou une autre remise :</p>
            <div role="radiogroup" aria-label="Type de remise" className="mb-2 grid grid-cols-2 gap-2">
              {([["PERCENT", "En %"], ["AMOUNT", "En MAD"]] as const).map(([k, label]) => <button type="button" role="radio" aria-checked={discKind === k} key={k} onClick={() => { setDiscKind(k); setDiscText(""); }} className={cn(chip(discKind === k), "h-12")}>{label}</button>)}
            </div>
            <div className="mb-2 flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-2.5">
              <span className="text-[15px] text-muted">Remise</span>
              <span className="num text-[26px] font-semibold" aria-live="polite">{discText === "" ? <span className="text-faint">0</span> : discText} {discKind === "PERCENT" ? "%" : "MAD"}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {["7", "8", "9", "4", "5", "6", "1", "2", "3"].map((k) => <button type="button" key={k} className={padKey} onClick={() => setDiscText((v) => typeKey(v, k))}>{k}</button>)}
              <button type="button" className={padKey} onClick={() => setDiscText((v) => typeKey(v, ","))}>,</button>
              <button type="button" className={padKey} onClick={() => setDiscText((v) => typeKey(v, "0"))}>0</button>
              <button type="button" aria-label="Effacer le dernier chiffre" className={padKey} onClick={() => setDiscText((v) => typeKey(v, "back"))}><Delete className="size-6" /></button>
            </div>
            {discTyped !== null && !discOk && <p role="alert" className="mt-3 rounded-xl bg-bad-soft px-4 py-3 text-[15px] text-bad">{discKind === "PERCENT" ? "La remise ne peut pas dépasser 100 %." : "La remise dépasse le total du ticket."}</p>}
            <button type="button" disabled={!discOk} onClick={() => { setDisc({ kind: discKind, value: discTyped! }); setDiscOpen(false); }} className="mt-3 h-16 w-full rounded-xl bg-accent text-[20px] font-semibold text-white active:opacity-90 disabled:opacity-40">Appliquer la remise</button>
          </div>
        </div>
      )}

      {/* Payment */}
      {paying && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/30 p-3" role="dialog" aria-modal aria-label="Encaissement">
          <div className="max-h-full w-full max-w-[460px] overflow-y-auto rounded-2xl border border-line bg-canvas p-4 shadow-pop">
            <div className="mb-3 flex items-center justify-between">
              <div><p className="text-[14px] text-muted">Total à payer</p><p className="num text-[34px] font-semibold leading-none">{money(total)} MAD</p></div>
              <button type="button" aria-label="Fermer" onClick={() => setPaying(false)} className="grid size-12 place-items-center rounded-xl border border-line bg-surface active:bg-subtle"><X className="size-5" /></button>
            </div>
            <div role="radiogroup" aria-label="Paiement" className="mb-3 grid grid-cols-2 gap-2">
              {([["CASH", "Espèces"], ["CARD", "Carte"]] as const).map(([k, label]) => <button type="button" role="radio" aria-checked={method === k} key={k} onClick={() => setMethod(k)} className={chip(method === k)}>{label}</button>)}
            </div>
            {method === "CASH" && (
              <>
                <div className="mb-2 flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-2.5">
                  <span className="text-[15px] text-muted">Reçu</span>
                  <span className="num text-[26px] font-semibold" aria-live="polite">{received === "" ? <span className="text-faint">montant exact</span> : `${received} MAD`}</span>
                </div>
                <div className="mb-2 grid grid-cols-4 gap-2">
                  <button type="button" onClick={() => setReceived("")} className={cn(chip(received === ""), "px-1 text-[15px]")}>Exact</button>
                  {notes.map((n) => <button type="button" key={n} onClick={() => setReceived(String(n))} className={cn(chip(received === String(n)), "px-1")}>{n}</button>)}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {["7", "8", "9", "4", "5", "6", "1", "2", "3"].map((k) => <button type="button" key={k} className={padKey} onClick={() => key(k)}>{k}</button>)}
                  <button type="button" className={padKey} onClick={() => key(",")}>,</button>
                  <button type="button" className={padKey} onClick={() => key("0")}>0</button>
                  <button type="button" aria-label="Effacer le dernier chiffre" className={padKey} onClick={() => key("back")}><Delete className="size-6" /></button>
                </div>
                <div className={cn("mt-3 flex items-center justify-between rounded-xl px-4 py-3 text-[18px] font-semibold", change !== null && change < 0 ? "bg-bad-soft text-bad" : "bg-accent-soft text-accent")}>
                  <span>{change !== null && change < 0 ? "Il manque" : "À rendre"}</span><span className="num text-[24px]">{money(Math.abs(change ?? 0))} MAD</span>
                </div>
              </>
            )}
            {error && <p role="alert" className="mt-3 rounded-xl bg-bad-soft px-4 py-3 text-[15px] text-bad">{error}</p>}
            <button type="button" disabled={pending || !canPay} onClick={pay} className="mt-3 h-16 w-full rounded-xl bg-accent text-[20px] font-semibold text-white active:opacity-90 disabled:opacity-40">{pending ? "Enregistrement…" : "Valider le paiement"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

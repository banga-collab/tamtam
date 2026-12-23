"use client";

import { Check, ClipboardList, Delete, Minus, Pencil, Percent, Plus, Printer, Trash2, X, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { playSound, unlockSound } from "@/lib/sound";
import { checkout, confirmOrder, keepOrder, pendingOrders, rejectOrder, type PendingOrder, type Ticket } from "./actions";

export interface PosItem { id: string; name: string; category: string; price: number; photo: string | null }

const money = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const chip = (on: boolean) => cn("h-14 shrink-0 rounded-full px-6 text-[16px] font-semibold select-none", on ? "bg-night text-white" : "bg-surface text-ink-2 shadow-card active:bg-subtle");
const plain = (v: string) => v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const newId = () => crypto.randomUUID();

const hhmm = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const where = (type: string | null, table: string | null) => (type === "EMPORTER" ? "À EMPORTER" : table ? `TABLE ${table}` : "SUR PLACE");
const paper = "ticket hidden print:block print:px-[3mm] print:py-[4mm] print:font-sans print:text-[12px] print:leading-[1.45] print:text-black";
const rule = "my-[2.5mm] border-t border-dashed border-black";

/** Top of every paper: logo, name, then the number and the table in a black band. */
function PaperHead({ restaurant, kind, number, at, type, table }: { restaurant: string; kind: string; number: number | null; at: Date; type: string | null; table: string | null }) {
  return (
    <>
      <img src="/logo-tamtam.png" alt="" className="mx-auto size-[22mm] rounded-full" style={{ filter: "grayscale(1) contrast(1.2)" }} />
      <p className="mt-[2mm] text-center text-[15px] font-bold uppercase tracking-[0.14em]">{restaurant}</p>
      <div className="mt-[3mm] flex items-stretch border-2 border-black">
        <div className="flex-1 px-[2mm] py-[1.5mm]">
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em]">{kind}</p>
          <p className="text-[24px] font-bold leading-none">N° {number ?? "—"}</p>
        </div>
        <div className="grid place-items-center bg-black px-[3mm] text-center text-[14px] font-bold leading-tight text-white" style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>{where(type, table)}</div>
      </div>
      <p className="mt-[1.5mm] flex justify-between text-[11px]"><span>{at.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long", year: "numeric" })}</span><span className="font-semibold">{hhmm(at)}</span></p>
    </>
  );
}

/** The ticket given to the customer after payment. Hidden on screen, alone on paper. */
function Receipt({ t, restaurant }: { t: Ticket; restaurant: string }) {
  const count = t.lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <div className={paper} style={{ width: "72mm" }}>
      <PaperHead restaurant={restaurant} kind="Ticket" number={t.number} at={new Date(t.at)} type={t.orderType} table={t.tableLabel} />
      <div className={rule} />
      <table className="w-full border-collapse">
        <thead><tr className="text-left text-[9px] uppercase tracking-[0.12em]"><th className="w-[8mm] pb-[1mm] font-semibold">Qté</th><th className="pb-[1mm] font-semibold">Article</th><th className="pb-[1mm] text-right font-semibold">MAD</th></tr></thead>
        <tbody>{t.lines.map((l, i) => (
          <tr key={i} className="align-top">
            <td className="py-[0.6mm] font-bold">{l.quantity}</td>
            <td className="py-[0.6mm] pr-[1mm]">{l.name}{l.quantity > 1 && <span className="block text-[10px]">{money(l.unitPrice)} l'unité</span>}</td>
            <td className="py-[0.6mm] text-right tabular-nums">{money(l.quantity * l.unitPrice)}</td>
          </tr>))}</tbody>
      </table>
      <div className={rule} />
      {t.discount > 0 && (
        <>
          <p className="flex justify-between"><span>Sous-total</span><span className="tabular-nums">{money(t.total + t.discount)}</span></p>
          <p className="flex justify-between"><span>Remise{t.discountLabel && t.discountLabel !== "Montant" ? ` ${t.discountLabel}` : ""}</span><span className="tabular-nums">−{money(t.discount)}</span></p>
        </>
      )}
      <p className="mt-[1mm] flex items-baseline justify-between border-y-2 border-black py-[1.5mm]"><span className="text-[13px] font-bold uppercase tracking-[0.1em]">Total</span><span className="text-[22px] font-bold leading-none tabular-nums">{money(t.total)} <span className="text-[11px]">MAD</span></span></p>
      <p className="mt-[1.5mm] flex justify-between"><span>{t.paymentMethod === "CARD" ? "Payé par carte" : "Payé en espèces"}</span><span className="tabular-nums">{money(t.received ?? t.total)}</span></p>
      {t.change !== null && t.change > 0 && <p className="flex justify-between font-bold"><span>Rendu</span><span className="tabular-nums">{money(t.change)}</span></p>}
      <p className="text-[11px]">{count} article{count > 1 ? "s" : ""}</p>
      <div className={rule} />
      <p className="text-center text-[13px] font-bold">Merci de votre visite</p>
      <p className="text-center text-[11px]">À très bientôt</p>
    </div>
  );
}

/** The slip printed when a tablet order arrives: what to prepare, for which table. Not a proof of payment. */
function OrderSlips({ orders, restaurant }: { orders: PendingOrder[]; restaurant: string }) {
  return (
    <>
      {orders.map((o) => (
        <div key={o.id} className={cn(paper, "break-after-page")} style={{ width: "72mm" }}>
          <PaperHead restaurant={restaurant} kind="Commande" number={o.number} at={new Date(o.at)} type={o.orderType} table={o.tableLabel} />
          <div className={rule} />
          <ul>{o.lines.map((l, i) => (
            <li key={i} className="flex items-baseline gap-[2mm] border-b border-dotted border-black py-[1.2mm] last:border-0">
              <span className="w-[9mm] shrink-0 text-[18px] font-bold leading-none">{l.quantity}×</span>
              <span className="text-[14px] font-semibold leading-tight">{l.name}</span>
            </li>))}</ul>
          <div className={rule} />
          <p className="flex items-baseline justify-between"><span className="text-[12px] font-bold uppercase tracking-[0.1em]">À payer au comptoir</span><span className="text-[16px] font-bold tabular-nums">{money(o.total)} MAD</span></p>
          <p className="mt-[2mm] text-center text-[10px]">Bon de préparation · ce n'est pas un ticket de caisse</p>
        </div>
      ))}
    </>
  );
}

export function PosScreen({ items, restaurant }: { items: PosItem[]; restaurant: string }) {
  const cats = useMemo(() => [...new Set(items.map((i) => i.category))], [items]);
  const [cat, setCat] = useState(cats[0] ?? "");
  const [find, setFind] = useState("");
  // "Print every ticket": kept on this device. The ticket goes to the printer as soon as the sale is saved.
  const [autoPrint, setAutoPrint] = useState(false);
  useEffect(() => { setAutoPrint(localStorage.getItem("pos.autoPrint") === "1"); }, []);
  useEffect(() => { autoRef.current = autoPrint; }, [autoPrint]);
  const toggleAutoPrint = () => setAutoPrint((v) => { localStorage.setItem("pos.autoPrint", v ? "0" : "1"); return !v; });
  // Typing a name looks in every family at once.
  const shown = find.trim() ? items.filter((i) => plain(i.name).includes(plain(find.trim()))) : items.filter((i) => i.category === cat);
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
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  // Tablet orders: asked every 4 seconds, with a sound when a new one arrives.
  const [orders, setOrders] = useState<PendingOrder[]>([]);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [openOrder, setOpenOrder] = useState<PendingOrder | null>(null);
  // What the waiter is changing in the open order: article → quantity. Saved only by « Confirmer ».
  const [draft, setDraft] = useState<Map<string, number>>(new Map());
  const [orderError, setOrderError] = useState<string | null>(null);
  // The list of articles to add, inside the order window.
  const [addOpen, setAddOpen] = useState(false);
  const [addFind, setAddFind] = useState("");
  const [addCat, setAddCat] = useState(cats[0] ?? "");
  const showOrder = (o: PendingOrder | null) => {
    setOpenOrder(o); setOrderError(null); setAddOpen(false); setAddFind("");
    const d = new Map<string, number>();
    if (o) for (const l of o.lines) if (byIdRef.current.has(l.menuItemId)) d.set(l.menuItemId, (d.get(l.menuItemId) ?? 0) + l.quantity);
    setDraft(d);
  };
  const draftQty = (id: string, d: number) => setDraft((m) => { const n = new Map(m); const q = Math.min(50, (n.get(id) ?? 0) + d); if (q <= 0) n.delete(id); else n.set(id, q); return n; });
  const seen = useRef<Set<string> | null>(null);
  // Slips waiting for the printer. Filled when the waiter confirms an order (if printing alone is on) or from the order window.
  const [slips, setSlips] = useState<PendingOrder[]>([]);
  const autoRef = useRef(false);
  const printSlips = (list: PendingOrder[]) => { setSlips(list); setTimeout(() => window.print(), 350); };
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const list = await pendingOrders();
        if (!alive) return;
        const fresh = seen.current ? list.filter((o) => !seen.current!.has(o.id)) : [];
        seen.current = new Set(list.map((o) => o.id));
        setOrders(list);
        if (fresh.length) playSound("order");
      } catch { /* offline for a moment: try again next tick */ }
    };
    tick();
    const t = setInterval(tick, 4000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const draftLines = [...draft].map(([id, quantity]) => ({ item: byId.get(id), quantity })).filter((l): l is { item: PosItem; quantity: number } => !!l.item);
  const draftTotal = draftLines.reduce((a, l) => a + l.item.price * l.quantity, 0);
  const draftChanged = !!openOrder && (draftLines.length !== openOrder.lines.length || openOrder.lines.some((l) => draft.get(l.menuItemId) !== l.quantity));
  const confirmDraft = () => {
    const o = openOrder;
    if (!o) return;
    start(async () => {
      const r = await confirmOrder({ orderId: o.id, lines: draftLines.map((l) => ({ menuItemId: l.item.id, quantity: l.quantity })) });
      if (!r.ok) { setOrderError(r.message); return; }
      setOrders((os) => os.map((x) => (x.id === r.order.id ? r.order : x)));
      showOrder(r.order);
      if (autoRef.current) printSlips([r.order]);
    });
  };
  // An open order put back in the ticket: add or change articles with the menu tiles, then save or cash in.
  const editOrder = (o: PendingOrder) => {
    const c = new Map<string, number>();
    for (const l of o.lines) if (byIdRef.current.has(l.menuItemId)) c.set(l.menuItemId, (c.get(l.menuItemId) ?? 0) + l.quantity);
    setCart(c); setDisc(null);
    setOrderType(o.orderType === "EMPORTER" ? "EMPORTER" : "SUR_PLACE");
    setTable(o.tableLabel ?? "");
    setOrderId(o.id); setOpenOrder(null); setPaying(false); setError(null); setKeepError(null);
  };
  const [keepError, setKeepError] = useState<string | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  /** Saves the ticket as an open order (new, or the one being changed) without cashing in. */
  const keep = () => start(async () => {
    setKeepError(null);
    const r = await keepOrder({ orderId: orderId ?? undefined, orderType, tableLabel: table || undefined, lines: [...cart].map(([menuItemId, quantity]) => ({ menuItemId, quantity })) });
    if (!r.ok) { setKeepError(r.message); return; }
    seen.current?.add(r.order.id); // ours: no "new order" sound
    setOrders((os) => (os.some((x) => x.id === r.order.id) ? os.map((x) => (x.id === r.order.id ? r.order : x)) : [...os, r.order]));
    setKept(`Commande n° ${r.order.number} enregistrée.`);
    setTimeout(() => setKept(null), 4000);
    if (autoRef.current) printSlips([r.order]);
    reset();
  });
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

  const lines = [...cart].map(([id, q]) => ({ item: byId.get(id)!, q })).filter((l) => l.item);
  /** The open order now in the ticket, if any. */
  const editing = orderId ? orders.find((o) => o.id === orderId) ?? null : null;
  const gross = lines.reduce((a, l) => a + l.item.price * l.q, 0);
  const discount = !disc ? 0 : Math.min(gross, disc.kind === "PERCENT" ? Math.round(gross * disc.value) / 100 : disc.value);
  const total = Math.round((gross - discount) * 100) / 100;
  const discTyped = discText === "" ? null : Number(discText.replace(",", "."));
  const discOk = discTyped !== null && discTyped > 0 && (discKind === "PERCENT" ? discTyped <= 100 : discTyped <= gross);
  const typeKey = (v: string, k: string) => k === "back" ? v.slice(0, -1) : k === "," ? (v.includes(",") ? v : (v || "0") + ",") : v.length >= 9 ? v : v + k;
  const count = lines.reduce((a, l) => a + l.q, 0);
  const add = (id: string, d: number) => { playSound(d > 0 ? "add" : "remove"); setCart((c) => {
    const n = new Map(c);
    const q = (n.get(id) ?? 0) + d;
    if (q <= 0) n.delete(id); else n.set(id, Math.min(999, q));
    return n;
  }); };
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
    if (r.ok) { setDone(r.ticket); if (autoPrint) setTimeout(() => window.print(), 300); if (orderId) setOrders((os) => os.filter((o) => o.id !== orderId)); } else setError(r.message);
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
              <button type="button" onClick={reset} className="h-16 brand rounded-2xl text-[19px] font-bold shadow-[0_12px_24px_-12px_rgb(240_53_106/0.8)] active:opacity-90">Nouvelle vente</button>
              <button type="button" onClick={() => window.print()} className="flex h-14 items-center justify-center gap-2 rounded-xl border border-line text-[16px] font-medium active:bg-subtle"><Printer className="size-5" /> Imprimer le ticket</button>
              <label className="flex h-12 cursor-pointer items-center justify-center gap-3 text-[15px] text-ink-2">
                <input type="checkbox" checked={autoPrint} onChange={toggleAutoPrint} className="size-5 accent-[#e8590c]" />
                Imprimer tout seul les tickets et les bons de commande
              </label>
            </div>
          </div>
        </div>
        <Receipt t={done} restaurant={restaurant} />
      </>
    );
  }

  return (
    <>
    <OrderSlips orders={slips} restaurant={restaurant} />
    <div onPointerDown={unlockSound} className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-1 print:hidden">
      {/* Menu */}
      <section className="flex min-h-0 min-w-0 flex-col p-3">
        {orders.length > 0 && (
          <div className="mb-3 shrink-0 rounded-2xl border-2 border-accent bg-accent-soft p-2.5" aria-live="polite">
            <p className="mb-2 px-1 text-[15px] font-semibold text-accent">{orders.length === 1 ? "1 commande en cours" : `${orders.length} commandes en cours`}</p>
            <div className="flex gap-2 overflow-x-auto">
              {orders.map((o) => (
                <button type="button" key={o.id} onClick={() => showOrder(o)} className={cn("flex h-[76px] shrink-0 flex-col justify-center rounded-xl border bg-surface px-4 text-left active:bg-subtle", o.confirmed ? "border-ok/40" : "border-accent/40")}>
                  <span className="text-[16px] font-semibold">n° {o.number} · {o.orderType === "EMPORTER" ? "À emporter" : o.tableLabel ? `Table ${o.tableLabel}` : "Sur place"}</span>
                  <span className="num text-[14px] text-muted">{money(o.total)} MAD · {new Date(o.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className={cn("text-[13px] font-semibold", o.confirmed ? "text-ok" : "text-accent")}>{o.confirmed ? "Confirmée · à encaisser" : "À confirmer"}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="mb-3 flex shrink-0 items-center gap-2">
          <label className="relative block w-[230px] shrink-0">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-faint" />
            <input value={find} onChange={(e) => setFind(e.target.value)} type="search" placeholder="Chercher un article" aria-label="Chercher un article" className="h-14 w-full rounded-full bg-surface pl-12 pr-4 text-[16px] shadow-card outline-none placeholder:text-faint focus:ring-2 focus:ring-accent" />
          </label>
          <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1" role="tablist" aria-label="Familles">
            {cats.map((c) => <button type="button" role="tab" aria-selected={!find.trim() && cat === c} key={c} className={chip(!find.trim() && cat === c)} onClick={() => { setCat(c); setFind(""); }}>{c}</button>)}
          </div>
        </div>
        <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-3 overflow-y-auto p-0.5 pb-2 sm:grid-cols-3 xl:grid-cols-4">
          {shown.map((i) => {
            const q = cart.get(i.id) ?? 0;
            return (
              <button type="button" key={i.id} onClick={() => add(i.id, 1)}
                className={cn("relative flex flex-col overflow-hidden rounded-[18px] bg-surface text-left shadow-card select-none transition-transform active:scale-[0.97]", q && "ring-[3px] ring-accent")}>
                {i.photo
                  ? <img src={i.photo} alt="" loading="lazy" className="h-[104px] w-full object-cover" />
                  : <span aria-hidden className="grid h-[104px] w-full place-items-center bg-fill text-[40px] font-bold text-faint">{i.name.slice(0, 1)}</span>}
                <span className="flex flex-1 flex-col justify-between gap-1 px-3.5 py-3">
                  <span className="text-[16px] font-semibold leading-5">{i.name}</span>
                  <span className="num text-[17px] font-bold text-accent-ink">{money(i.price)} <span className="text-[12px] font-semibold text-muted">MAD</span></span>
                </span>
                {q > 0 && <span className="num absolute right-2.5 top-2.5 grid size-10 place-items-center rounded-full bg-accent text-[17px] font-bold text-white shadow-[0_2px_8px_rgb(0_0_0/0.3)]">{q}</span>}
              </button>
            );
          })}
          {items.length > 0 && shown.length === 0 && <p className="col-span-full py-10 text-center text-[16px] text-muted">Aucun article ne correspond à « {find.trim()} ».</p>}
          {items.length === 0 && <p className="col-span-full py-10 text-center text-[16px] text-muted">Aucun article à la carte. Ajoutez vos plats dans « Recettes et menu ».</p>}
        </div>
      </section>

      {/* Ticket */}
      <aside className="flex max-h-[46dvh] min-h-0 min-w-0 flex-col border-t border-line bg-surface lg:max-h-none lg:border-l lg:border-t-0" aria-label="Ticket">
        {editing && (
          <div className="flex shrink-0 items-center gap-2 bg-accent-soft px-3 py-2 text-[15px] font-semibold text-accent-ink">
            <Pencil className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate">Vous modifiez la commande n° {editing.number}</span>
            <button type="button" onClick={reset} className="h-10 shrink-0 rounded-full bg-surface px-4 text-[14px] font-semibold text-ink active:bg-subtle">Annuler</button>
          </div>
        )}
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
              {item.photo ? <img src={item.photo} alt="" className="size-12 shrink-0 rounded-xl object-cover" /> : <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-xl bg-fill text-[18px] font-bold text-faint">{item.name.slice(0, 1)}</span>}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[16px] font-medium">{item.name}</div>
                <div className="num text-[13.5px] text-muted">{money(item.price)} × {q}</div>
              </div>
              <button type="button" aria-label={`Un ${item.name} de moins`} onClick={() => add(item.id, -1)} className="grid size-12 place-items-center rounded-full bg-fill active:bg-fill-strong">{q === 1 ? <X className="size-5" /> : <Minus className="size-5" />}</button>
              <span className="num w-8 text-center text-[18px] font-semibold">{q}</span>
              <button type="button" aria-label={`Un ${item.name} de plus`} onClick={() => add(item.id, 1)} className="grid size-12 place-items-center rounded-full bg-fill active:bg-fill-strong"><Plus className="size-5" /></button>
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
          {keepError && <p role="alert" className="rounded-xl bg-bad-soft px-4 py-2.5 text-[15px] text-bad">{keepError}</p>}
          {kept && <p role="status" className="rounded-xl bg-ok-soft px-4 py-2.5 text-[15px] font-medium text-ok">{kept}</p>}
          <button type="button" disabled={lines.length === 0 || pending} onClick={keep} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl border border-line-strong bg-surface text-[17px] font-semibold active:bg-subtle disabled:opacity-40">
            <ClipboardList className="size-5" /> {editing ? `Enregistrer la commande n° ${editing.number}` : "Garder la commande, payer plus tard"}
          </button>
          <button type="button" disabled={lines.length === 0} onClick={() => { setPaying(true); setError(null); }} className="h-16 w-full brand rounded-2xl text-[20px] font-bold shadow-[0_12px_24px_-12px_rgb(240_53_106/0.8)] active:opacity-90 disabled:opacity-40">Encaisser</button>
        </div>
      </aside>

      {/* Tablet order: the waiter checks it with the customer, changes it if needed, then confirms. */}
      {openOrder && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/30 p-3" role="dialog" aria-modal aria-label="Commande de la tablette">
          <div className={cn("max-h-full w-full overflow-y-auto rounded-2xl border border-line bg-canvas p-4 shadow-pop", addOpen ? "max-w-[980px]" : "max-w-[520px]")}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <p className={cn("text-[14px] font-semibold", openOrder.confirmed ? "text-ok" : "text-accent")}>{openOrder.confirmed ? "Commande en cours" : "Commande de la tablette · à confirmer"}</p>
                <p className="text-[24px] font-semibold">n° {openOrder.number} · {openOrder.orderType === "EMPORTER" ? "À emporter" : openOrder.tableLabel ? `Table ${openOrder.tableLabel}` : "Sur place"}</p>
              </div>
              <button type="button" aria-label="Fermer" onClick={() => showOrder(null)} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line bg-surface active:bg-subtle"><X className="size-5" /></button>
            </div>
            <div className={cn(addOpen && "md:grid md:grid-cols-2 md:items-start md:gap-4")}>
            <div>
            <ul className="mb-2 max-h-[34dvh] overflow-y-auto rounded-xl border border-line bg-surface">
              {draftLines.length === 0 && <li className="px-4 py-5 text-center text-[15px] text-muted">Plus aucun article. Ajoutez-en un, ou refusez la commande.</li>}
              {draftLines.map(({ item, quantity }) => (
                <li key={item.id} className="flex items-center gap-2 border-b border-line/70 px-3 py-2 last:border-0">
                  <span className="min-w-0 flex-1 text-[16px]"><span className="block truncate font-medium">{item.name}</span><span className="num text-[14px] text-muted">{money(item.price * quantity)}</span></span>
                  <button type="button" aria-label={`Un ${item.name} de moins`} onClick={() => draftQty(item.id, -1)} className="grid size-12 place-items-center rounded-full bg-fill active:bg-fill-strong">{quantity === 1 ? <Trash2 className="size-5 text-bad" /> : <Minus className="size-5" />}</button>
                  <span className="num w-7 text-center text-[19px] font-semibold">{quantity}</span>
                  <button type="button" aria-label={`Un ${item.name} de plus`} onClick={() => draftQty(item.id, 1)} className="grid size-12 place-items-center rounded-full bg-fill active:bg-fill-strong"><Plus className="size-5" /></button>
                </li>
              ))}
            </ul>
            {openOrder.lines.some((l) => !byId.has(l.menuItemId)) && <p className="mb-2 px-1 text-[14px] text-bad">Un article commandé n'est plus à la carte : il a été retiré.</p>}
            <button type="button" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)} className="mb-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface text-[16px] font-semibold active:bg-subtle">
              {addOpen ? <X className="size-5" /> : <Plus className="size-5" />} {addOpen ? "Fermer la liste des articles" : "Ajouter un article"}
            </button>
            <p className="mb-3 flex items-baseline justify-between px-1"><span className="text-muted">Total{draftChanged ? " après modification" : ""}</span><span className="num text-[28px] font-semibold">{money(draftTotal)} MAD</span></p>
            {orderError && <p role="alert" className="mb-3 rounded-xl bg-bad-soft px-4 py-3 text-[15px] text-bad">{orderError}</p>}
            <div className="grid grid-cols-[1fr_2fr] gap-2">
              <button type="button" disabled={pending} onClick={() => { const o = openOrder; if (!confirm("Refuser cette commande ?")) return; start(async () => { const r = await rejectOrder(o.id); if (r?.ok) { setOrders((os) => os.filter((x) => x.id !== o.id)); showOrder(null); } else setOrderError(r?.message ?? "La commande n'a pas pu être refusée."); }); }} className="h-16 rounded-xl border border-line bg-surface text-[17px] font-medium text-bad active:bg-subtle disabled:opacity-40">Refuser</button>
              {openOrder.confirmed && !draftChanged ? (
                <button type="button" onClick={() => takeOrder(openOrder)} className="h-16 brand rounded-2xl text-[19px] font-bold shadow-[0_12px_24px_-12px_rgb(240_53_106/0.8)] active:opacity-90">Encaisser</button>
              ) : (
                <button type="button" disabled={pending || draftLines.length === 0} onClick={confirmDraft} className="flex h-16 items-center justify-center gap-2 rounded-2xl bg-night text-[18px] font-bold text-white active:opacity-90 disabled:opacity-40"><Check className="size-5" /> {pending ? "Un instant…" : openOrder.confirmed ? "Confirmer la modification" : "Confirmer la commande"}</button>
              )}
            </div>
            <button type="button" onClick={() => editOrder(openOrder)} className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-fill text-[16px] font-semibold active:bg-fill-strong"><Pencil className="size-5" /> Ajouter des articles depuis le menu</button>
            {openOrder.confirmed && !draftChanged && <button type="button" onClick={() => printSlips([openOrder])} className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-fill text-[16px] font-semibold active:bg-fill-strong"><Printer className="size-5" /> Imprimer le bon de commande</button>}
            </div>
            {addOpen && (
              <div className="mb-3 rounded-xl border border-line bg-surface p-2.5 md:mb-0">
                <label className="mb-2 flex h-12 items-center gap-2 rounded-xl bg-fill px-3"><Search className="size-5 shrink-0 text-muted" />
                  <input value={addFind} onChange={(e) => setAddFind(e.target.value)} placeholder="Chercher un article" aria-label="Chercher un article à ajouter" className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-faint" />
                </label>
                {!addFind.trim() && (
                  <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
                    {cats.map((c) => <button type="button" key={c} aria-pressed={addCat === c} onClick={() => setAddCat(c)} className={cn("h-11 shrink-0 rounded-full px-4 text-[14px] font-semibold", addCat === c ? "bg-night text-white" : "bg-fill active:bg-fill-strong")}>{c}</button>)}
                  </div>
                )}
                <div className="grid max-h-[250px] grid-cols-2 gap-1.5 overflow-y-auto md:max-h-[52dvh]">
                  {(addFind.trim() ? items.filter((i) => plain(i.name).includes(plain(addFind.trim()))) : items.filter((i) => i.category === addCat)).map((i) => (
                    <button type="button" key={i.id} onClick={() => draftQty(i.id, 1)} className={cn("flex min-h-14 items-center gap-2 rounded-xl px-3 py-1.5 text-left active:bg-fill-strong", draft.has(i.id) ? "bg-accent-soft" : "bg-fill")}>
                      <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[15px] font-medium leading-tight">{i.name}</span><span className="num text-[13px] text-muted">{money(i.price)}</span></span>
                      {draft.has(i.id) ? <span className="num grid size-8 shrink-0 place-items-center rounded-full bg-accent text-[15px] font-bold text-white">{draft.get(i.id)}</span> : <Plus className="size-5 shrink-0 text-muted" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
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
            <button type="button" disabled={!discOk} onClick={() => { setDisc({ kind: discKind, value: discTyped! }); setDiscOpen(false); }} className="mt-3 h-16 w-full brand rounded-2xl text-[20px] font-bold shadow-[0_12px_24px_-12px_rgb(240_53_106/0.8)] active:opacity-90 disabled:opacity-40">Appliquer la remise</button>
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
            <button type="button" disabled={pending || !canPay} onClick={pay} className="mt-3 h-16 w-full brand rounded-2xl text-[20px] font-bold shadow-[0_12px_24px_-12px_rgb(240_53_106/0.8)] active:opacity-90 disabled:opacity-40">{pending ? "Enregistrement…" : "Valider le paiement"}</button>
          </div>
        </div>
      )}
    </div>
    </>
  );
}

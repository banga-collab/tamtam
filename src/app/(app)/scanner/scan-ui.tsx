"use client";

import { playSound, unlockSound } from "@/lib/sound";
import { ArrowRight, Camera, CameraOff, Minus, Plus, ScanBarcode, Trash2, X, ArrowDownToLine, ArrowUpFromLine, ArrowLeftRight, Search, Check, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { FamilyIcon, Level, PlaceIcon } from "@/components/ui/stock-visuals";
import { cn } from "@/lib/cn";
import { findByTag, readTag } from "@/lib/tags";
import { createCameraReader } from "@/lib/camera-reader";
import { checkDigitOk, clean, codeAtEnd } from "@/lib/scan-codes";
import { addBarcode, fixCount, freshStock, moveScans, removeBarcode, saveScans, throwAway, undoScan } from "./actions";
import { fmt, isLow, one, PlaceCard, ProductCard, show } from "./scan-cards";

export interface ScanProduct { id: string; name: string; unitLabel: string; unitFactor: number; pack: string; packUnits: number; stock: number; /** minimum wanted, in stock units */ min: number; max: number | null; family: string; /** main place */ main: string; /** stock of each place, in stock units */ at: Record<string, number> }
export interface ScanCode { id: string; code: string; productId: string; unitsPerScan: number; label: string }

/** One of the last actions, ready to show. */
export interface Recent { id: string; product: string; kind: "IN" | "OUT" | "MOVE" | "LOSS" | "FIX"; quantity: string; where: string; when: string }
export interface ScanPlace { id: string; name: string }
/** Several articles in a row. IN = arrives, OUT = used, MOVE = changes place. */
type Mode = "IN" | "OUT" | "MOVE";
/** What was just scanned on the first screen. `via` = the department the article was opened from. */
type Hit = { kind: "place"; id: string } | { kind: "product"; id: string; units: number; place: string; via?: string };
interface Line { codeId: string; scans: number }

// Chrome on Android reads barcodes from the camera; other browsers may not.
interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: new (o?: { formats?: string[] }) => Detector } }

const chip = (on: boolean) => cn("h-14 rounded-full border px-5 text-[16px] font-medium select-none", on ? "border-accent/30 bg-accent-soft font-semibold text-accent-ink" : "border-line bg-surface text-ink-2 active:bg-subtle");

/** "Crème fraîche" is found by typing "creme". */
const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function ScanScreen({ products, codes: initialCodes, places, recent }: { products: ScanProduct[]; codes: ScanCode[]; places: ScanPlace[]; recent: Recent[] }) {
  // A server action, not router.refresh(): without a connection, router.refresh() reloads the page and loses the screen.
  const [, startFresh] = useTransition();
  const fresh = useCallback(() => startFresh(async () => { try { await freshStock(); } catch { /* no connection: keep the figures shown */ } }), []);
  // Another tablet or the till may have changed the stock: read it again when this screen comes back in front.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") fresh(); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [fresh]);
  // Moving: where the products leave from, and where they go. Filled by scanning the place labels, or by hand.
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [codes, setCodes] = useState(initialCodes);
  const [mode, setMode] = useState<Mode>("IN");
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  // First screen: scan a department to see what is left in it, or an article to add or take some.
  // `started` = the other way of working, a list of several articles saved together.
  const [started, setStarted] = useState(false);
  const choose = (m: Mode) => { setMode(m); setStarted(true); setMsg(null); setHit(null); setPickOpen(false); };
  const [hit, setHit] = useState<Hit | null>(null);
  const [qty, setQty] = useState("");
  // Read through a ref: when a reader types its code in the quantity field, the quantity from before is put back here.
  const qtyNow = useRef("");
  qtyNow.current = qty;
  const openProduct = (p: ScanProduct, units: number, via?: string) => {
    const asked = String(Math.round((units / p.unitFactor) * 1000) / 1000).replace(".", ",");
    setMsg(null); setPickOpen(false);
    // The same article scanned again: one more pack, in the same department.
    if (hit?.kind === "product" && hit.id === p.id) {
      const now = Number(qtyNow.current.replace(",", ".")) || 0;
      setQty(String(Math.round((now + units / p.unitFactor) * 1000) / 1000).replace(".", ","));
      return;
    }
    // Another article while the first one was not saved: say so, never drop it silently.
    const left = hit?.kind === "product" ? byId.get(hit.id) : undefined;
    if (left) setMsg({ ok: false, text: `${left.name} n'a pas été enregistré. Scannez-le encore si besoin.` });
    // Department first, then the article: stay in that department.
    const from = via ?? (hit?.kind === "place" ? hit.id : hit?.kind === "product" ? hit.via : undefined);
    const holds = places.filter((pl) => (p.at[pl.id] ?? 0) > 0);
    const place = from ?? (places.some((pl) => pl.id === p.main) && ((p.at[p.main] ?? 0) > 0 || holds.length === 0) ? p.main : holds[0]?.id ?? places[0]?.id ?? "");
    setHit({ kind: "product", id: p.id, units, place, via: from });
    setQty(asked);
  };
  const packOf = (p: ScanProduct) => (p.packUnits > 1 ? p.packUnits : p.unitFactor);
  const closeHit = () => { setMsg(null); setHit(hit?.kind === "product" && hit.via ? { kind: "place", id: hit.via } : null); };
  /** The connection can drop in a kitchen: never lose the screen, and never let someone save twice without checking. */
  const guard = (job: () => Promise<void>) => start(async () => {
    try { await job(); } catch { playSound("unknown"); setMsg({ ok: false, text: "Connexion coupée. Avant de recommencer, vérifiez le stock : l'enregistrement est peut-être passé." }); }
  });
  /** Entrée, Sortie, or Déplacer when `to` is given. */
  const saveOne = (m: Mode, units: number, to?: string) => guard(async () => {
    if (hit?.kind !== "product") return;
    const p = byId.get(hit.id)!, name = (id: string) => places.find((x) => x.id === id)?.name ?? "";
    const lines = [{ productId: p.id, units }];
    const r = m === "MOVE" ? await moveScans({ from: hit.place, to, lines }) : await saveScans({ mode: m, placeId: hit.place, lines });
    if (!r.ok) { playSound("unknown"); setMsg({ ok: false, text: r.message }); return; }
    playSound("add");
    setHit(hit.via ? { kind: "place", id: hit.via } : null);
    setMsg({ ok: true, undo: r.data, text: m === "MOVE" ? `Déplacé : ${show(p, units)} de ${p.name}, ${name(hit.place)} → ${name(to!)}.` : `${m === "IN" ? "Entrée" : "Sortie"} enregistrée : ${show(p, units)} de ${p.name}, ${name(hit.place)}.` });
  });
  const back = () => setHit(hit?.kind === "product" && hit.via ? { kind: "place", id: hit.via } : null);
  const loseOne = (units: number, reason: string, why: string) => guard(async () => {
    if (hit?.kind !== "product") return;
    const p = byId.get(hit.id)!;
    const r = await throwAway({ productId: p.id, placeId: hit.place, units, reason });
    if (!r.ok) { playSound("unknown"); setMsg({ ok: false, text: r.message }); return; }
    playSound("add"); back();
    setMsg({ ok: true, undo: r.data, text: `Perte enregistrée : ${show(p, units)} de ${p.name} (${why.toLowerCase()}).` });
  });
  const fixOne = (units: number) => guard(async () => {
    if (hit?.kind !== "product") return;
    const p = byId.get(hit.id)!, pl = places.find((x) => x.id === hit.place)?.name ?? "";
    const r = await fixCount({ productId: p.id, placeId: hit.place, units });
    if (!r.ok) { playSound("unknown"); setMsg({ ok: false, text: r.message }); return; }
    playSound("add"); back();
    setMsg({ ok: true, text: `${r.message} ${p.name}, ${pl} : ${show(p, units)}.` });
  });
  const undo = (ids: string[]) => guard(async () => { const r = await undoScan(ids); setMsg({ ok: r.ok, text: r.message }); });
  // Products without a barcode: a list of large buttons, opened on demand.
  const [pickOpen, setPickOpen] = useState(false);
  const [codesOpen, setCodesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [unknown, setUnknown] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; undo?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const byCode = useMemo(() => new Map(codes.map((c) => [c.code, c])), [codes]);
  // Products without a barcode, picked from the list: one "virtual code" per product and size.
  const [manual, setManual] = useState<ScanCode[]>([]);
  const [picked, setPicked] = useState("");
  const allCodes = useMemo(() => [...codes, ...manual], [codes, manual]);
  const addManual = (p: ScanProduct, kind: "pack" | "unit") => {
    const id = `${kind}:${p.id}`;
    if (!manual.some((m) => m.id === id)) {
      setManual((ms) => [...ms, { id, code: id, productId: p.id, unitsPerScan: kind === "pack" ? p.packUnits : p.unitFactor, label: kind === "pack" ? p.pack : `1 ${one(p.unitLabel)}` }]);
    }
    playSound("scan");
    setMsg(null);
    addScan(id);
  };

  const addScan = (codeId: string, d = 1) => setLines((ls) => {
    const i = ls.findIndex((l) => l.codeId === codeId);
    if (i < 0) return d > 0 ? [{ codeId, scans: d }, ...ls] : ls;
    const n = [...ls];
    const scans = n[i].scans + d;
    if (scans <= 0) n.splice(i, 1); else n[i] = { codeId, scans };
    return n;
  });

  const scanPlace = (pl: ScanPlace) => {
    playSound("scan");
    // Article first, then the department: it says where the article goes or comes from.
    if (!started && hit?.kind === "product") { setHit({ ...hit, place: pl.id }); return; }
    if (!started) { setPickOpen(false); setHit({ kind: "place", id: pl.id }); return; }
    if (mode !== "MOVE") setMode("MOVE");
    if (!from) { setFrom(pl.id); setMsg({ ok: true, text: `Départ : ${pl.name}. Scannez maintenant le département d'arrivée.` }); }
    else if (pl.id === from) setMsg({ ok: true, text: `${pl.name} est déjà le département de départ. Scannez celui d'arrivée.` });
    else { setTo(pl.id); setMsg({ ok: true, text: `Arrivée : ${pl.name}. Scannez les produits à déplacer.` }); }
  };
  /** The tablet keyboard only shows when the field gets the focus again. */
  const search = (on: boolean) => {
    setPickOpen(on); setPicked(""); setTyped(""); setMsg(null);
    if (on && !started) setHit(null);
    setTimeout(() => { input.current?.blur(); input.current?.focus({ preventScroll: true }); }, 0);
  };
  const q = plain(typed);
  const matches = products.filter((x) => !q || plain(x.name).includes(q));
  const pick = (x: ScanProduct) => {
    setTyped("");
    if (!started) openProduct(x, packOf(x));
    else if (x.packUnits > 1 && x.packUnits !== x.unitFactor) setPicked(x.id);
    else { addManual(x, "unit"); setPickOpen(false); }
  };
  /** Enter in the field: a code from a reader, or a name typed by hand. */
  const codeIn = (raw: string) => codeAtEnd(raw, (c) => !!readTag(c) || byCode.has(c));
  const submit = (raw: string) => {
    const code = pickOpen ? codeIn(raw) : raw;
    if (!code) { if (q && matches.length > 0 && !picked) pick(matches[0]); return; }
    setTyped(""); setPickOpen(false);
    handle(code);
  };
  const handle = (raw: string) => {
    const code = clean(raw);
    if (code.length < 3) return;
    setMsg(null);
    if (!started) fresh(); // always the stock of this very moment
    // Labels printed by the app: a place, or a product.
    const tag = readTag(code);
    if (tag?.kind === "place") {
      const pl = findByTag(places, tag.key);
      if (pl) scanPlace(pl); else { playSound("unknown"); setMsg({ ok: false, text: "Cette étiquette de département n'existe plus. Imprimez-en une nouvelle dans « Étiquettes »." }); }
      return;
    }
    if (tag?.kind === "product") {
      const p = findByTag(products, tag.key);
      if (!p) { playSound("unknown"); setMsg({ ok: false, text: "Cette étiquette de produit n'existe plus. Imprimez-en une nouvelle dans « Étiquettes »." }); }
      else if (!started) { playSound("scan"); openProduct(p, packOf(p)); }
      else addManual(p, p.packUnits > 1 && p.packUnits !== p.unitFactor ? "pack" : "unit");
      return;
    }
    const known = byCode.get(code);
    const article = known && byId.get(known.productId);
    if (known && !article) { playSound("unknown"); setMsg({ ok: false, text: "Ce produit est archivé. Réactivez-le dans « Stock »." }); }
    else if (known && article && !started) { playSound("scan"); openProduct(article, known.unitsPerScan); }
    else if (known) { playSound("scan"); addScan(known.id); }
    // A wrong digit is not a new product: ask for another scan instead of opening the "unknown code" window.
    else if (!checkDigitOk(code)) { playSound("unknown"); setMsg({ ok: false, text: "Code mal lu. Scannez encore une fois." }); }
    else { playSound("unknown"); setUnknown(code); }
  };

  // Keep the scan field ready: a USB or Bluetooth scanner types the code then Enter.
  // Read through a ref: a delayed refocus must not steal the focus from the "unknown code" window.
  const modalOpen = useRef(false);
  modalOpen.current = !!unknown;
  const refocus = () => {
    if (modalOpen.current) return;
    const active = document.activeElement;
    // Never take the focus from a list or a field the person is using.
    if (active && active !== input.current && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
    input.current?.focus({ preventScroll: true });
  };
  useEffect(() => { if (!unknown) input.current?.focus({ preventScroll: true }); }, [unknown, mode, lines.length, started, from, to, hit, pickOpen]);

  // Camera
  const [cam, setCam] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const handleRef = useRef(handle);
  handleRef.current = handle;
  const paused = useRef(false);
  // One article at a time on the first screen: the camera waits while its quantity is being entered.
  paused.current = !!unknown || (!started && hit?.kind === "product");
  const single = useRef(true);
  single.current = !started;
  useEffect(() => {
    if (!cam) return;
    // The camera only opens on a secure page (https), never on http://192.168…
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCamError("La caméra ne s'ouvre que sur l'adresse sécurisée https://tamtam-chi.vercel.app. Ouvrez le scanner depuis cette adresse.");
      setCam(false);
      return;
    }
    let stopped = false;
    let last = "";
    let lastAt = 0;
    let seen = "";
    let seenAt = 0;
    // The same pack stays in front of the camera: count it once every 2 seconds.
    const found = (value: string | undefined) => {
      if (!value || stopped) return;
      if (value === last && Date.now() - lastAt < 2000) {
        // First screen: a label left in front of the camera is one scan, until it goes away. Lists count it again.
        if (single.current) lastAt = Date.now();
        return;
      }
      if (paused.current) return;
      // One blurry image can give a wrong code: wait until two images in a row agree, and drop codes with a wrong check digit.
      if (!checkDigitOk(clean(value))) return;
      if (value !== seen || Date.now() - seenAt > 1500) { seen = value; seenAt = Date.now(); return; }
      seen = "";
      last = value; lastAt = Date.now();
      handleRef.current(value);
    };
    const failed = (e: unknown) => {
      if (stopped) return;
      const name = (e as { name?: string })?.name;
      setCamError(
        name === "NotAllowedError" ? "L'accès à la caméra est refusé. Touchez le cadenas à côté de l'adresse, autorisez la caméra, puis réessayez."
          : name === "NotFoundError" || name === "OverconstrainedError" ? "Aucune caméra trouvée sur cet appareil."
            : name === "NotReadableError" ? "La caméra est déjà utilisée par une autre application. Fermez-la et réessayez."
              : "La caméra n'a pas pu démarrer. Réessayez, ou utilisez un lecteur de codes-barres USB ou Bluetooth.",
      );
      setCam(false);
    };
    const constraints: MediaStreamConstraints = { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };
    let cleanup = () => {};

    (async () => {
      // Built-in reader (Chrome on Android, Mac) when it knows the usual retail codes; otherwise a reader that works in every browser.
      let native: Detector | null = null;
      try {
        const D = window.BarcodeDetector as (typeof window.BarcodeDetector & { getSupportedFormats?: () => Promise<string[]> }) | undefined;
        const formats = D && D.getSupportedFormats ? await D.getSupportedFormats() : [];
        if (D && formats.includes("ean_13")) native = new D({ formats: formats.filter((x) => ["ean_13", "ean_8", "upc_a", "upc_e", "itf", "code_128", "code_39", "qr_code"].includes(x)) });
      } catch { native = null; }

      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia(constraints); } catch (e) { failed(e); return; }
      let timer: ReturnType<typeof setTimeout> | undefined;
      cleanup = () => { clearTimeout(timer); stream.getTracks().forEach((t) => t.stop()); };
      if (stopped) { cleanup(); return; }
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => {});
      let read: (v: HTMLVideoElement) => Promise<string | undefined>;
      try {
        if (native) { const d = native; read = async (x) => (await d.detect(x))[0]?.rawValue; }
        else { const r = await createCameraReader(); read = async (x) => r(x); }
      } catch (e) { cleanup(); failed(e); return; }
      const loop = async () => {
        if (stopped) return;
        if (v.readyState >= 2 && !document.hidden) {
          try { found(await read(v)); } catch { /* frame not ready */ }
        }
        if (!stopped) timer = setTimeout(loop, 150);
      };
      loop();
    })();
    return () => { stopped = true; cleanup(); };
  }, [cam]);

  const rows = lines.map((l) => {
    const c = allCodes.find((x) => x.id === l.codeId)!;
    const p = byId.get(c?.productId ?? "");
    return c && p ? { l, c, p, units: l.scans * c.unitsPerScan } : null;
  }).filter((r) => r !== null);

  const save = () => guard(async () => {
    const list = rows.map((x) => ({ productId: x.p.id, units: x.units }));
    const r = mode === "MOVE" ? await moveScans({ from, to, lines: list }) : await saveScans({ mode, lines: list });
    playSound(r.ok ? "add" : "unknown");
    setMsg({ ok: r.ok, text: r.message, undo: r.ok ? r.data : undefined });
    if (r.ok) setLines([]);
  });

  return (
    <div className="space-y-3" onPointerDown={unlockSound} onKeyDown={unlockSound}>
      {started && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-2.5 shadow-card">
          <button type="button" onClick={() => { setStarted(false); setCam(false); setPickOpen(false); setLines([]); setFrom(""); setTo(""); setMsg(null); }} className="flex h-12 items-center gap-2 rounded-full bg-accent-soft px-4 text-[16px] font-semibold text-accent-ink active:opacity-80">{({ IN: "Plusieurs entrées", OUT: "Plusieurs sorties", MOVE: "Déplacer" })[mode]} <X className="size-4" /></button>
          {mode === "MOVE" && from && <>
            <button type="button" onClick={() => { setFrom(""); setTo(""); }} className="flex h-12 items-center gap-2 rounded-full bg-fill px-4 text-[16px] font-semibold active:bg-fill-strong">De : {places.find((p) => p.id === from)?.name} <X className="size-4" /></button>
            {to && <><ArrowRight className="size-5 shrink-0 text-muted" aria-hidden />
              <button type="button" onClick={() => setTo("")} className="flex h-12 items-center gap-2 rounded-full bg-fill px-4 text-[16px] font-semibold active:bg-fill-strong">Vers : {places.find((p) => p.id === to)?.name} <X className="size-4" /></button></>}
          </>}
        </div>
      )}

      {started && mode === "MOVE" && (!from || !to) && (
        <div className="rounded-2xl bg-surface p-4 shadow-card">
          <h2 className="mb-1 text-[19px] font-semibold">{!from ? "D'où ça part ?" : "Où ça va ?"}</h2>
          <p className="mb-3 text-[15px] text-muted">Touchez le département, ou scannez son étiquette.</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {places.filter((p) => p.id !== from).map((p) => (
              <button type="button" key={p.id} onClick={() => (!from ? setFrom(p.id) : setTo(p.id))} className="min-h-[72px] rounded-xl bg-fill px-4 text-left text-[18px] font-semibold active:bg-fill-strong">{p.name}</button>
            ))}
          </div>
        </div>
      )}

      <div className={cn("space-y-3", started && mode === "MOVE" && (!from || !to) && "hidden")}>
      <form onSubmit={(e) => { e.preventDefault(); submit(input.current?.value ?? typed); }} className="flex flex-wrap gap-2">
        <label className="flex h-16 min-w-0 flex-1 basis-72 items-center gap-3 rounded-2xl border-2 border-accent/50 bg-surface px-4 focus-within:border-accent">
          <ScanBarcode className="size-7 shrink-0 text-accent" />
          <input
            ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={() => setTimeout(refocus, 300)}
            inputMode={pickOpen ? "text" : "none"} autoComplete="off" aria-label={pickOpen ? "Nom ou code de l'article" : "Code-barres"}
            placeholder={pickOpen ? "Nom ou code…" : "Scannez ici…"}
            className="h-full min-w-0 flex-1 bg-transparent text-[20px] !outline-none placeholder:text-faint"
          />
        </label>
        <button type="button" onClick={() => { setCamError(null); setCam((c) => !c); }} className={cn(chip(cam), "flex items-center gap-2 px-4")} aria-pressed={cam}>
          {cam ? <CameraOff className="size-5" /> : <Camera className="size-5" />} {cam ? "Arrêter" : "Caméra"}
        </button>
        <button type="button" onClick={() => search(!pickOpen)} className={cn(chip(pickOpen), "flex items-center gap-2 px-4")} aria-pressed={pickOpen}>{pickOpen ? <X className="size-5" /> : <Search className="size-5" />} {pickOpen ? "Fermer" : "Chercher"}</button>
      </form>
      {pickOpen && (
        <div className="rounded-2xl border border-line bg-surface p-3">
          {(() => {
            const p = byId.get(picked);
            if (p) return (
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 basis-40 truncate text-[18px] font-semibold">{p.name}</span>
                <button type="button" onClick={() => { addManual(p, "pack"); setPickOpen(false); }} className="h-14 rounded-xl bg-accent px-4 text-[16px] font-bold text-white active:opacity-90">+ 1 {p.pack} <span className="font-normal">({fmt(p.packUnits / p.unitFactor)} {p.unitLabel})</span></button>
                <button type="button" onClick={() => { addManual(p, "unit"); setPickOpen(false); }} className="h-14 rounded-xl border border-accent px-4 text-[16px] font-semibold text-accent active:bg-accent-soft">+ 1 {one(p.unitLabel)}</button>
                <button type="button" onClick={() => setPicked("")} className="h-14 rounded-xl bg-fill px-4 text-[16px] font-semibold active:bg-fill-strong">Autre produit</button>
              </div>
            );
            return (
              <div className="grid max-h-[min(400px,44dvh)] grid-cols-2 gap-2 overflow-y-auto md:grid-cols-3">
                {matches.map((x) => (
                  <button type="button" key={x.id} onClick={() => pick(x)} className="flex min-h-[68px] items-center gap-2.5 rounded-xl bg-fill px-3 py-2 text-left active:bg-fill-strong">
                    <FamilyIcon name={x.family} article={x.name} />
                    <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[16px] font-medium leading-tight">{x.name}</span><span className="num text-[14px] text-muted">{show(x, x.stock)}</span><Level stock={x.stock} min={x.min} max={x.max} className="mt-1 h-1.5" /></span>
                  </button>
                ))}
                {matches.length === 0 && <p className="col-span-full px-2 py-5 text-[16px] text-muted">Aucun article ne correspond à « {typed} ».</p>}
              </div>
            );
          })()}
        </div>
      )}
      {camError && <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-[16px] text-warn">{camError}</p>}
      {cam && (
        <div className={cn("relative overflow-hidden rounded-2xl bg-black", !started && hit?.kind === "product" && "absolute size-px opacity-0")}>
          <video ref={video} playsInline muted className={cn("mx-auto w-full object-cover", !started && hit ? "h-[120px]" : "max-h-[38dvh]")} />
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[56%] w-[min(420px,64%)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-[3px] border-white shadow-[0_0_0_999px_rgb(0_0_0/0.35)]" />
          {!hit && <p className="absolute inset-x-0 bottom-2 text-center text-[16px] font-semibold text-white">Placez le code-barres dans le cadre</p>}
        </div>
      )}

      {msg && (
        <div className={cn("flex items-center gap-3 rounded-xl px-4 py-2.5 text-[16px] font-medium", msg.ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>
          <p role="status" className="min-w-0 flex-1">{msg.text}</p>
          {msg.undo && <button type="button" disabled={pending} onClick={() => undo(msg.undo!)} className="flex h-12 shrink-0 items-center gap-2 rounded-full bg-surface px-5 text-[16px] font-semibold text-ink active:bg-subtle disabled:opacity-50"><Undo2 className="size-5" /> Annuler</button>}
        </div>
      )}

      {!started && hit?.kind === "place" && (() => {
        const pl = places.find((x) => x.id === hit.id);
        return pl && <PlaceCard place={pl} products={products} onPick={(p) => openProduct(p, packOf(p), pl.id)} onMove={() => { choose("MOVE"); setFrom(pl.id); setTo(""); }} onClose={closeHit} />;
      })()}
      {!started && hit?.kind === "product" && (() => {
        const p = byId.get(hit.id);
        return p && <ProductCard key={p.id} product={p} places={places} placeId={hit.place} scanUnits={packOf(p) === hit.units || hit.units !== p.unitFactor ? hit.units : packOf(p)} qty={qty} pending={pending} codeIn={codeIn}
          onPlace={(id) => setHit({ ...hit, place: id })} onQty={setQty} onScan={(code, before) => { qtyNow.current = before; setQty(before); handle(code); }} onSave={saveOne} onLoss={loseOne} onFix={fixOne} onClose={closeHit} onQtyBlur={() => setTimeout(refocus, 300)} />;
      })()}
      {!started && !hit && !pickOpen && (
        <>
          {!moreOpen && <section className="rounded-2xl bg-surface p-4 shadow-card">
            <h2 className="mb-3 text-[18px] font-semibold">Que reste-t-il dans…</h2>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {places.map((pl) => {
                const here = products.filter((p) => Math.abs(p.at[pl.id] ?? 0) > 1e-9);
                const c = here.length, low = here.filter(isLow).length;
                return (
                  <button type="button" key={pl.id} onClick={() => { setMsg(null); setHit({ kind: "place", id: pl.id }); }} className="flex min-h-[104px] flex-col items-start rounded-2xl bg-fill px-3.5 py-3 text-left active:bg-fill-strong">
                    <PlaceIcon name={pl.name} className="mb-1.5" />
                    <span className="block text-[17px] font-semibold leading-tight">{pl.name}</span>
                    <span className="mt-0.5 text-[15px] text-muted">{c === 0 ? "Vide" : `${c} article${c > 1 ? "s" : ""}`}{low > 0 && <b className="font-semibold text-warn"> · {low} à racheter</b>}</span>
                  </button>
                );
              })}
            </div>
          </section>}
          {!moreOpen && !msg && recent.length > 0 && (
            <section className="rounded-2xl bg-surface px-4 py-2.5 shadow-card">
              <h2 className="mb-0 text-[18px] font-semibold">Derniers gestes</h2>
              <ul>{recent.map((r) => <RecentRow key={r.id} r={r} pending={pending} onUndo={() => undo([r.id])} />)}</ul>
            </section>
          )}
          <button type="button" onClick={() => { setMoreOpen((o) => !o); setCodesOpen(false); }} aria-expanded={moreOpen} className="h-12 rounded-full px-4 text-[16px] font-semibold text-ink-2 active:bg-fill">{moreOpen ? "Moins d'options" : "Plus d'options"}</button>
          {moreOpen && (
          <section className="rounded-2xl bg-surface p-4 shadow-card">
            <h2 className="mb-3 text-[18px] font-semibold">Pour plusieurs articles d'un coup</h2>
            <div className="grid grid-cols-3 gap-2">
              {([["IN", "Entrées", <ArrowDownToLine key="i" className="size-6" />], ["OUT", "Sorties", <ArrowUpFromLine key="i" className="size-6" />], ["MOVE", "Déplacer", <ArrowLeftRight key="i" className="size-6" />]] as const).map(([m, title, icon]) => (
                <button type="button" key={m} onClick={() => choose(m)} className="flex min-h-[64px] items-center justify-center gap-2.5 rounded-xl bg-fill px-3 text-[17px] font-semibold active:bg-fill-strong"><span className="text-accent">{icon}</span>{title}</button>
              ))}
            </div>
          </section>
          )}
        </>
      )}

      {started && <>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-center text-[16px] text-muted">
{mode === "IN" ? "Scannez chaque pack ou article reçu." : mode === "MOVE" ? "Scannez chaque produit qui change de département." : "Scannez ce qui part en cuisine ou au bar."} Chaque scan s'ajoute ici.
          </p>
        ) : (
          <ul className="max-h-[236px] overflow-y-auto">
            {rows.map(({ l, c, p, units }) => (
              <li key={l.codeId} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/70 px-4 py-3 last:border-0">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="truncate text-[17px] font-medium">{p.name}</div>
                  <div className="text-[15px] text-muted">{l.scans} × {c.label} = <span className="num font-semibold text-ink">{fmt(units / p.unitFactor)} {p.unitLabel}</span></div>
                </div>
                <button type="button" aria-label="Un scan de moins" onClick={() => addScan(l.codeId, -1)} className="grid size-12 place-items-center rounded-xl border border-line active:bg-subtle">{l.scans === 1 ? <X className="size-5" /> : <Minus className="size-5" />}</button>
                <span className="num w-8 text-center text-[19px] font-semibold">{l.scans}</span>
                <button type="button" aria-label="Un scan de plus" onClick={() => addScan(l.codeId, 1)} className="grid size-12 place-items-center rounded-xl border border-line active:bg-subtle"><Plus className="size-5" /></button>
                <div className="num w-32 text-right text-[14px] text-muted">
{mode === "MOVE" ? "Stock total inchangé" : <>Stock : {fmt(p.stock / p.unitFactor)} → <span className="font-semibold text-ink">{fmt((p.stock + (mode === "IN" ? units : -units)) / p.unitFactor)}</span></>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
        <button type="button" disabled={rows.length === 0 || pending || (mode === "MOVE" && (!from || !to || from === to))} onClick={save} className="flex h-[68px] w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[20px] font-bold text-white active:opacity-90 disabled:opacity-40">
          {pending ? "Enregistrement…" : mode === "IN" ? <><Check className="size-6" /> Ajouter au stock</> : mode === "MOVE" ? (from && to ? `Déplacer vers « ${places.find((p) => p.id === to)?.name ?? ""} »` : "Choisissez le départ et l'arrivée") : <><Check className="size-6" /> Retirer du stock</>}
        </button>
      </>}

      </div>

      {!hit && !started && moreOpen && <button type="button" onClick={() => setCodesOpen((o) => !o)} aria-expanded={codesOpen} className="h-11 text-[15px] text-muted underline-offset-4 active:underline">{codesOpen ? "Masquer les codes-barres enregistrés" : "Voir les codes-barres enregistrés"}</button>}
      {codesOpen && !hit && !started && moreOpen && <>
      <KnownCodes codes={codes} byId={byId} onRemove={(id) => { setCodes((cs) => cs.filter((c) => c.id !== id)); setLines((ls) => ls.filter((l) => l.codeId !== id)); }} />
      </>}

      {unknown && (
        <NewCode
          code={unknown} products={products}
          onCancel={() => setUnknown(null)}
          onSaved={(c) => { setCodes((cs) => [...cs, c]); setUnknown(null); playSound("scan"); const p = byId.get(c.productId); if (started) addScan(c.id); else if (p) openProduct(p, c.unitsPerScan); }}
        />
      )}
    </div>
  );
}

const KIND = { IN: ["Entrée", ArrowDownToLine], OUT: ["Sortie", ArrowUpFromLine], MOVE: ["Déplacé", ArrowLeftRight], LOSS: ["Jeté", Trash2], FIX: ["Corrigé", Check] } as const;

/** Two touches to cancel an older action: the first asks, the second does it. */
function RecentRow({ r, pending, onUndo }: { r: Recent; pending: boolean; onUndo: () => void }) {
  const [sure, setSure] = useState(false);
  // The question goes away by itself. Not on blur: the scan field takes the focus back at once.
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 5000);
    return () => clearTimeout(t);
  }, [sure]);
  const [label, Icon] = KIND[r.kind];
  return (
    <li className="flex min-h-[52px] items-center gap-3 border-b border-line/70 last:border-0">
      <Icon className="size-5 shrink-0 text-muted" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[16px] font-medium">{label} <span className="num font-bold">{r.quantity}</span> · {r.product}</div>
        <div className="truncate text-[14px] text-muted">{r.where} · {r.when}</div>
      </div>
      <button type="button" disabled={pending} onClick={() => { if (sure) { setSure(false); onUndo(); } else setSure(true); }}
        className={cn("flex h-12 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-semibold disabled:opacity-50", sure ? "bg-bad text-white" : "bg-fill active:bg-fill-strong")}><Undo2 className="size-4" /> {sure ? "Oui, annuler" : "Annuler"}</button>
    </li>
  );
}

function NewCode({ code, products, onCancel, onSaved }: { code: string; products: ScanProduct[]; onCancel: () => void; onSaved: (c: ScanCode) => void }) {
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<ScanProduct | null>(null);
  const [kind, setKind] = useState<"PACK" | "ONE" | "OTHER">("PACK");
  const [other, setOther] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const list = products.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);
  const one = pick && pick.unitLabel === "pièces";
  const units = !pick ? 0 : kind === "PACK" ? pick.packUnits : kind === "ONE" ? 1 : Number(other.replace(",", ".")) * pick.unitFactor;
  const label = !pick ? "" : kind === "PACK" ? pick.pack : kind === "ONE" ? "À l'unité" : `${other} ${pick.unitLabel}`;
  const save = () => start(async () => {
    if (!pick) return;
    const r = await addBarcode({ code, productId: pick.id, unitsPerScan: units, label });
    if (r.ok && r.data) onSaved(r.data); else setErr(r.message);
  });
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/30 p-3" role="dialog" aria-modal aria-label="Nouveau code-barres">
      <div className="max-h-full w-full max-w-[520px] overflow-y-auto rounded-2xl border border-line bg-canvas p-4 shadow-pop">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-[18px] font-semibold">Code inconnu</p>
            <p className="num text-[16px] text-muted">{code}</p>
            <p className="mt-1 text-[15px] text-ink-2">À quel produit correspond-il ? Il sera reconnu tout seul la prochaine fois.</p>
          </div>
          <button type="button" aria-label="Fermer" onClick={onCancel} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line bg-surface active:bg-subtle"><X className="size-5" /></button>
        </div>
        {!pick ? (
          <>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher le produit…" aria-label="Chercher le produit" autoFocus className="mb-2 h-14 w-full rounded-xl border border-line bg-surface px-4 text-[17px] outline-none focus:border-accent" />
            <div className="grid max-h-[46dvh] gap-1.5 overflow-y-auto">
              {list.map((p) => (
                <button type="button" key={p.id} onClick={() => { setPick(p); setKind(p.packUnits > 1 ? "PACK" : "ONE"); }} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 text-left active:bg-subtle">
                  <span className="text-[16px] font-medium">{p.name}</span><span className="text-[14px] text-muted">{p.pack}</span>
                </button>
              ))}
              {list.length === 0 && <p className="py-6 text-center text-muted">Aucun produit. Créez-le d'abord dans « Stock ».</p>}
            </div>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setPick(null)} className="mb-3 flex min-h-14 w-full items-center justify-between rounded-xl border border-accent bg-accent-soft px-4 text-left">
              <span className="text-[17px] font-semibold">{pick.name}</span><span className="text-[15px] text-accent">Changer</span>
            </button>
            <p className="mb-2 text-[16px] font-medium">Ce code est sur :</p>
            <div className="grid gap-2">
              {pick.packUnits > 1 && (
                <button type="button" onClick={() => setKind("PACK")} className={cn(chip(kind === "PACK"), "text-left")}>{pick.pack} = {fmt(pick.packUnits / pick.unitFactor)} {pick.unitLabel}</button>
              )}
              {one && <button type="button" onClick={() => setKind("ONE")} className={cn(chip(kind === "ONE"), "text-left")}>Un seul article (1 pièce)</button>}
              <button type="button" onClick={() => setKind("OTHER")} className={cn(chip(kind === "OTHER"), "text-left")}>Autre quantité</button>
              {kind === "OTHER" && (
                <label className="flex items-center gap-3 text-[16px]">
                  <input value={other} onChange={(e) => setOther(e.target.value)} inputMode="decimal" placeholder="0" autoFocus className="num h-14 w-32 rounded-xl border border-line bg-surface px-3 text-right text-[20px] outline-none focus:border-accent" />
                  {pick.unitLabel} par scan
                </label>
              )}
            </div>
            {err && <p role="alert" className="mt-3 rounded-xl bg-bad-soft px-4 py-3 text-[16px] text-bad">{err}</p>}
            <button type="button" disabled={pending || !(units > 0)} onClick={save} className="mt-3 h-16 w-full rounded-xl bg-accent text-[19px] font-semibold text-white active:opacity-90 disabled:opacity-40">
              {pending ? "Enregistrement…" : `Enregistrer${units > 0 ? ` : 1 scan = ${fmt(units / pick.unitFactor)} ${pick.unitLabel}` : ""}`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function KnownCodes({ codes, byId, onRemove }: { codes: ScanCode[]; byId: Map<string, ScanProduct>; onRemove: (id: string) => void }) {
  const [, start] = useTransition();
  if (codes.length === 0) return null;
  return (
    <details className="rounded-2xl border border-line bg-surface">
      <summary className="flex min-h-14 cursor-pointer items-center px-5 text-[16px] font-medium">Codes enregistrés ({codes.length})</summary>
      <ul className="border-t border-line">
        {codes.map((c) => {
          const p = byId.get(c.productId);
          return (
            <li key={c.id} className="flex items-center gap-3 border-b border-line/70 px-5 py-2.5 last:border-0">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[16px] font-medium">{p?.name ?? "Produit archivé"} · {c.label}</div>
                <div className="num text-[14px] text-muted">{c.code} · 1 scan = {p ? `${fmt(c.unitsPerScan / p.unitFactor)} ${p.unitLabel}` : c.unitsPerScan}</div>
              </div>
              <button type="button" aria-label={`Retirer le code ${c.code}`} onClick={() => { if (confirm("Retirer ce code ?")) start(async () => { const r = await removeBarcode(c.id); if (r.ok) onRemove(c.id); }); }} className="grid size-12 place-items-center rounded-xl border border-line text-muted active:bg-subtle"><Trash2 className="size-5" /></button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

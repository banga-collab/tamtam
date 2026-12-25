"use client";

import { playSound, unlockSound } from "@/lib/sound";
import { ArrowRight, Camera, CameraOff, Keyboard, Minus, Plus, ScanBarcode, Trash2, X, ArrowDownToLine, ArrowUpFromLine, ArrowLeftRight, Search, ListPlus, Check } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { findByTag, readTag } from "@/lib/tags";
import { checkDigitOk, clean } from "@/lib/scan-codes";
import { addBarcode, moveScans, removeBarcode, saveScans } from "./actions";
import { fmt, one, PlaceCard, ProductCard, show } from "./scan-cards";

export interface ScanProduct { id: string; name: string; unitLabel: string; unitFactor: number; pack: string; packUnits: number; stock: number; /** main place */ main: string; /** stock of each place, in stock units */ at: Record<string, number> }
export interface ScanCode { id: string; code: string; productId: string; unitsPerScan: number; label: string }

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

export function ScanScreen({ products, codes: initialCodes, places }: { products: ScanProduct[]; codes: ScanCode[]; places: ScanPlace[] }) {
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
  const openProduct = (p: ScanProduct, units: number, via?: string) => {
    const asked = String(Math.round((units / p.unitFactor) * 1000) / 1000).replace(".", ",");
    setMsg(null); setPickOpen(false);
    // The same article scanned again: one more pack, in the same department.
    if (hit?.kind === "product" && hit.id === p.id) {
      const now = Number(qty.replace(",", ".")) || 0;
      setQty(String(Math.round((now + units / p.unitFactor) * 1000) / 1000).replace(".", ","));
      return;
    }
    // Department first, then the article: stay in that department.
    const from = via ?? (hit?.kind === "place" ? hit.id : hit?.kind === "product" ? hit.via : undefined);
    const holds = places.filter((pl) => (p.at[pl.id] ?? 0) > 0);
    const place = from ?? (places.some((pl) => pl.id === p.main) && ((p.at[p.main] ?? 0) > 0 || holds.length === 0) ? p.main : holds[0]?.id ?? places[0]?.id ?? "");
    setHit({ kind: "product", id: p.id, units, place, via: from });
    setQty(asked);
  };
  const packOf = (p: ScanProduct) => (p.packUnits > 1 ? p.packUnits : p.unitFactor);
  const closeHit = () => { setMsg(null); setHit(hit?.kind === "product" && hit.via ? { kind: "place", id: hit.via } : null); };
  const saveOne = (m: "IN" | "OUT", units: number) => start(async () => {
    if (hit?.kind !== "product") return;
    const p = byId.get(hit.id)!, pl = places.find((x) => x.id === hit.place)!;
    const r = await saveScans({ mode: m, placeId: hit.place, lines: [{ productId: p.id, units }] });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setHit(hit.via ? { kind: "place", id: hit.via } : null);
    setMsg({ ok: true, text: `${m === "IN" ? "Entrée" : "Sortie"} enregistrée : ${show(p, units)} de ${p.name}, ${pl.name}. Vous pouvez scanner la suite.` });
  });
  // Products without a barcode: a list of large buttons, opened on demand.
  const [pickOpen, setPickOpen] = useState(false);
  const [pickFind, setPickFind] = useState("");
  const [codesOpen, setCodesOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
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
    if (!started) { setPickOpen(false); setHit({ kind: "place", id: pl.id }); return; }
    if (mode !== "MOVE") setMode("MOVE");
    if (!from) { setFrom(pl.id); setMsg({ ok: true, text: `Départ : ${pl.name}. Scannez maintenant le département d'arrivée.` }); }
    else if (pl.id === from) setMsg({ ok: true, text: `${pl.name} est déjà le département de départ. Scannez celui d'arrivée.` });
    else { setTo(pl.id); setMsg({ ok: true, text: `Arrivée : ${pl.name}. Scannez les produits à déplacer.` }); }
  };
  const handle = (raw: string) => {
    const code = clean(raw);
    if (code.length < 3) return;
    setMsg(null);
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
  useEffect(() => { if (!unknown) input.current?.focus({ preventScroll: true }); }, [unknown, mode, lines.length, started, from, to, hit]);

  // Camera
  const [cam, setCam] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const handleRef = useRef(handle);
  handleRef.current = handle;
  const paused = useRef(false);
  paused.current = !!unknown;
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
      if (!value || paused.current || stopped) return;
      if (value === last && Date.now() - lastAt < 2000) return;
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

      if (native) {
        let stream: MediaStream;
        try { stream = await navigator.mediaDevices.getUserMedia(constraints); } catch (e) { failed(e); return; }
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current!;
        v.srcObject = stream;
        await v.play().catch(() => {});
        let timer: ReturnType<typeof setTimeout>;
        const loop = async () => {
          if (stopped) return;
          if (v.readyState >= 2) {
            try { found((await native!.detect(v))[0]?.rawValue); } catch { /* frame not ready */ }
          }
          timer = setTimeout(loop, 200);
        };
        loop();
        cleanup = () => { clearTimeout(timer); stream.getTracks().forEach((t) => t.stop()); };
      } else {
        try {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 150, delayBetweenScanSuccess: 250 });
          const controls = await reader.decodeFromConstraints(constraints, video.current!, (result) => { if (result) found(result.getText()); });
          if (stopped) { controls.stop(); return; }
          cleanup = () => controls.stop();
        } catch (e) { failed(e); }
      }
    })();
    return () => { stopped = true; cleanup(); };
  }, [cam]);

  const rows = lines.map((l) => {
    const c = allCodes.find((x) => x.id === l.codeId)!;
    const p = byId.get(c?.productId ?? "");
    return c && p ? { l, c, p, units: l.scans * c.unitsPerScan } : null;
  }).filter((r) => r !== null);

  const save = () => start(async () => {
    const list = rows.map((x) => ({ productId: x.p.id, units: x.units }));
    const r = mode === "MOVE" ? await moveScans({ from, to, lines: list }) : await saveScans({ mode, lines: list });
    setMsg({ ok: r.ok, text: r.message });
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
      <form onSubmit={(e) => { e.preventDefault(); handle(input.current?.value ?? typed); setTyped(""); }} className="flex flex-wrap gap-2">
        <label className="flex h-16 min-w-0 flex-1 basis-72 items-center gap-3 rounded-2xl border-2 border-accent/50 bg-surface px-4 focus-within:border-accent">
          <ScanBarcode className="size-7 shrink-0 text-accent" />
          <input
            ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={() => setTimeout(refocus, 300)}
            inputMode={typing ? "text" : "none"} autoComplete="off" aria-label="Code-barres"
            placeholder={typing ? "Tapez le code puis Entrée" : (started ? "Scannez un article…" : "Scannez ici…")}
            className="h-full min-w-0 flex-1 bg-transparent text-[20px] outline-none placeholder:text-faint"
          />
        </label>
        <button type="button" onClick={() => setTyping((t) => !t)} className={cn(chip(typing), "flex items-center gap-2 px-4")} aria-pressed={typing}><Keyboard className="size-5" /> Taper</button>
        <button type="button" onClick={() => { setCamError(null); setCam((c) => !c); }} className={cn(chip(cam), "flex items-center gap-2 px-4")} aria-pressed={cam}>
          {cam ? <CameraOff className="size-5" /> : <Camera className="size-5" />} {cam ? "Arrêter" : "Caméra"}
        </button>
        <button type="button" onClick={() => { setPickOpen((o) => !o); setPicked(""); setPickFind(""); }} className={cn(chip(pickOpen), "flex items-center gap-2 px-4")} aria-pressed={pickOpen}><ListPlus className="size-5" /> Sans code-barres</button>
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
            const q = pickFind.trim().toLowerCase();
            return (
              <>
                <label className="mb-2 flex h-12 items-center gap-2 rounded-xl bg-fill px-3"><Search className="size-5 shrink-0 text-muted" />
                  <input value={pickFind} onChange={(e) => setPickFind(e.target.value)} placeholder="Chercher le produit" aria-label="Chercher un produit sans code-barres" className="h-full min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-faint" />
                </label>
                <div className="grid max-h-[200px] grid-cols-2 gap-2 overflow-y-auto md:grid-cols-3">
                  {products.filter((x) => !q || x.name.toLowerCase().includes(q)).map((x) => (
                    <button type="button" key={x.id} onClick={() => {
                      if (!started) openProduct(x, packOf(x));
                      else if (x.packUnits > 1 && x.packUnits !== x.unitFactor) setPicked(x.id);
                      else { addManual(x, "unit"); setPickOpen(false); }
                    }} className="min-h-14 rounded-xl bg-fill px-3 py-2 text-left text-[16px] font-medium active:bg-fill-strong"><span className="line-clamp-2">{x.name}</span></button>
                  ))}
                </div>
              </>
            );
          })()}
        </div>
      )}
      {camError && <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-[16px] text-warn">{camError}</p>}
      {cam && (
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video ref={video} playsInline muted className="mx-auto max-h-[38dvh] w-full object-cover" />
          <div className="pointer-events-none absolute inset-x-[12%] top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" />
          <p className="absolute inset-x-0 bottom-2 text-center text-[15px] text-white/90">Placez le code-barres sur la ligne rouge</p>
        </div>
      )}

      {msg && <p role="status" className={cn("rounded-xl px-4 py-3 text-[16px] font-medium", msg.ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>{msg.text}</p>}

      {!started && hit?.kind === "place" && (() => {
        const pl = places.find((x) => x.id === hit.id);
        return pl && <PlaceCard place={pl} products={products} onPick={(p) => openProduct(p, p.unitFactor, pl.id)} onMove={() => { choose("MOVE"); setFrom(pl.id); setTo(""); }} onClose={closeHit} />;
      })()}
      {!started && hit?.kind === "product" && (() => {
        const p = byId.get(hit.id);
        return p && <ProductCard product={p} places={places} placeId={hit.place} scanUnits={packOf(p) === hit.units || hit.units !== p.unitFactor ? hit.units : packOf(p)} qty={qty} pending={pending}
          onPlace={(id) => setHit({ ...hit, place: id })} onQty={setQty} onScan={(code) => { setQty(""); handle(code); }} onSave={saveOne} onClose={closeHit} onQtyBlur={() => setTimeout(refocus, 300)} />;
      })()}
      {!started && !hit && !pickOpen && (
        <>
          <section className="rounded-2xl bg-surface p-4 shadow-card">
            <h2 className="mb-3 text-[18px] font-semibold">Que reste-t-il dans…</h2>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {places.map((pl) => {
                const c = products.filter((p) => Math.abs(p.at[pl.id] ?? 0) > 1e-9).length;
                return (
                  <button type="button" key={pl.id} onClick={() => { setMsg(null); setHit({ kind: "place", id: pl.id }); }} className="min-h-[76px] rounded-xl bg-fill px-4 py-2 text-left active:bg-fill-strong">
                    <span className="block text-[17px] font-semibold leading-tight">{pl.name}</span><span className="text-[15px] text-muted">{c === 0 ? "Vide" : `${c} article${c > 1 ? "s" : ""}`}</span>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="rounded-2xl bg-surface p-4 shadow-card">
            <h2 className="mb-3 text-[18px] font-semibold">Plusieurs articles à la fois</h2>
            <div className="grid grid-cols-3 gap-2">
              {([["IN", "Entrées", <ArrowDownToLine key="i" className="size-6" />], ["OUT", "Sorties", <ArrowUpFromLine key="i" className="size-6" />], ["MOVE", "Déplacer", <ArrowLeftRight key="i" className="size-6" />]] as const).map(([m, title, icon]) => (
                <button type="button" key={m} onClick={() => choose(m)} className="flex min-h-[64px] items-center justify-center gap-2.5 rounded-xl bg-fill px-3 text-[17px] font-semibold active:bg-fill-strong"><span className="text-accent">{icon}</span>{title}</button>
              ))}
            </div>
          </section>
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

      {!hit && <button type="button" onClick={() => setCodesOpen((o) => !o)} aria-expanded={codesOpen} className="h-11 text-[15px] text-muted underline-offset-4 active:underline">{codesOpen ? "Masquer les codes-barres enregistrés" : "Voir les codes-barres enregistrés"}</button>}
      {codesOpen && !hit && <>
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

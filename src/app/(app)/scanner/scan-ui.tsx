"use client";

import { playSound, unlockSound } from "@/lib/sound";
import { ArrowRight, Camera, CameraOff, Keyboard, Minus, Plus, ScanBarcode, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { findByTag, readTag } from "@/lib/tags";
import { addBarcode, moveScans, removeBarcode, saveScans } from "./actions";

export interface ScanProduct { id: string; name: string; unitLabel: string; unitFactor: number; pack: string; packUnits: number; stock: number }
export interface ScanCode { id: string; code: string; productId: string; unitsPerScan: number; label: string }

export interface ScanPlace { id: string; name: string }
/** IN = arrives, OUT = used, MOVE = changes place, INFO = just look at the product. */
type Mode = "IN" | "OUT" | "MOVE" | "INFO";
interface Line { codeId: string; scans: number }

// Chrome on Android reads barcodes from the camera; other browsers may not.
interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: new (o?: { formats?: string[] }) => Detector } }

/** "pièces" → "pièce" after the number 1; kg and L stay as they are. */
const one = (unit: string) => unit.replace(/s$/, "");
const fmt = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const chip = (on: boolean) => cn("h-14 rounded-full border px-5 text-[16px] font-medium select-none", on ? "border-accent/30 bg-accent-soft font-semibold text-accent-ink" : "border-line bg-surface text-ink-2 active:bg-subtle");
const clean = (raw: string) => raw.replace(/[\s\u0000-\u001f]/g, "").slice(0, 64);

export function ScanScreen({ products, codes: initialCodes, places }: { products: ScanProduct[]; codes: ScanCode[]; places: ScanPlace[] }) {
  const router = useRouter();
  // Moving: where the products leave from, and where they go. Filled by scanning the place labels, or by hand.
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [codes, setCodes] = useState(initialCodes);
  const [mode, setMode] = useState<Mode>("IN");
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
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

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
    if (mode !== "MOVE") setMode("MOVE");
    if (!from) { setFrom(pl.id); setMsg({ ok: true, text: `Départ : ${pl.name}. Scannez maintenant le lieu d'arrivée.` }); }
    else if (pl.id === from) setMsg({ ok: true, text: `${pl.name} est déjà le lieu de départ. Scannez le lieu d'arrivée.` });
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
      if (pl) scanPlace(pl); else { playSound("unknown"); setMsg({ ok: false, text: "Cette étiquette de lieu n'existe plus. Imprimez-en une nouvelle dans « Étiquettes »." }); }
      return;
    }
    if (tag?.kind === "product") {
      const p = findByTag(products, tag.key);
      if (!p) { playSound("unknown"); setMsg({ ok: false, text: "Cette étiquette de produit n'existe plus. Imprimez-en une nouvelle dans « Étiquettes »." }); }
      else if (mode === "INFO") { playSound("scan"); router.push(`/produits/${p.id}`); }
      else addManual(p, p.packUnits > 1 && p.packUnits !== p.unitFactor ? "pack" : "unit");
      return;
    }
    const known = byCode.get(code);
    if (known && mode === "INFO") { playSound("scan"); router.push(`/produits/${known.productId}`); }
    else if (known) { playSound("scan"); addScan(known.id); }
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
  useEffect(() => { if (!unknown) input.current?.focus({ preventScroll: true }); }, [unknown, mode, lines.length]);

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
    // The same pack stays in front of the camera: count it once every 2 seconds.
    const found = (value: string | undefined) => {
      if (!value || paused.current || stopped) return;
      if (value === last && Date.now() - lastAt < 2000) return;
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
          const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 150, delayBetweenScanSuccess: 600 });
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
    <div className="space-y-4" onPointerDown={unlockSound} onKeyDown={unlockSound}>
      <div role="radiogroup" aria-label="Que faites-vous ?" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <button type="button" role="radio" aria-checked={mode === "IN"} onClick={() => setMode("IN")} className={chip(mode === "IN")}>Entrée — ça arrive</button>
        <button type="button" role="radio" aria-checked={mode === "OUT"} onClick={() => setMode("OUT")} className={chip(mode === "OUT")}>Sortie — c'est utilisé</button>
        <button type="button" role="radio" aria-checked={mode === "MOVE"} onClick={() => setMode("MOVE")} className={chip(mode === "MOVE")}>Déplacer — change de lieu</button>
        <button type="button" role="radio" aria-checked={mode === "INFO"} onClick={() => setMode("INFO")} className={chip(mode === "INFO")}>Voir — où est-il ?</button>
      </div>

      {mode === "MOVE" && (
        <div className="rounded-2xl border border-line bg-surface p-3">
          <p className="mb-2 text-[15px] text-ink-2">Scannez l'étiquette du lieu de départ, puis celle du lieu d'arrivée. Ou choisissez-les ici.</p>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Lieu de départ" value={from} onChange={(e) => setFrom(e.target.value)} className="h-14 min-w-0 flex-1 basis-52 rounded-xl border border-line bg-surface px-3 text-[17px]">
              <option value="">— Départ —</option>
              {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <ArrowRight className="size-6 shrink-0 text-muted" aria-hidden />
            <select aria-label="Lieu d'arrivée" value={to} onChange={(e) => setTo(e.target.value)} className="h-14 min-w-0 flex-1 basis-52 rounded-xl border border-line bg-surface px-3 text-[17px]">
              <option value="">— Arrivée —</option>
              {places.filter((p) => p.id !== from).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>
      )}
      {mode === "INFO" && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-[16px]">Scannez un produit : sa fiche s'ouvre, avec le stock de chaque lieu et tout son historique.</p>}

      <form onSubmit={(e) => { e.preventDefault(); handle(typed); setTyped(""); }} className="flex flex-wrap gap-2">
        <label className="flex h-16 min-w-0 flex-1 basis-72 items-center gap-3 rounded-2xl border-2 border-accent/50 bg-surface px-4 focus-within:border-accent">
          <ScanBarcode className="size-7 shrink-0 text-accent" />
          <input
            ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={() => setTimeout(refocus, 300)}
            inputMode={typing ? "text" : "none"} autoComplete="off" aria-label="Code-barres"
            placeholder={typing ? "Tapez le code puis Entrée" : "Scannez un article…"}
            className="h-full min-w-0 flex-1 bg-transparent text-[20px] outline-none placeholder:text-faint"
          />
        </label>
        <button type="button" onClick={() => setTyping((t) => !t)} className={cn(chip(typing), "flex items-center gap-2 px-4")} aria-pressed={typing}><Keyboard className="size-5" /> Taper</button>
        <button type="button" onClick={() => { setCamError(null); setCam((c) => !c); }} className={cn(chip(cam), "flex items-center gap-2 px-4")} aria-pressed={cam}>
          {cam ? <CameraOff className="size-5" /> : <Camera className="size-5" />} {cam ? "Arrêter" : "Caméra"}
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3">
        <label htmlFor="sans-code" className="w-full text-[15px] font-medium text-ink-2">Sans code-barres : choisissez le produit</label>
        <select id="sans-code" value={picked} onChange={(e) => setPicked(e.target.value)} className="h-14 min-w-0 flex-1 basis-60 rounded-xl border border-line bg-surface px-3 text-[17px]">
          <option value="">— Choisir un produit —</option>
          {[...products].sort((a, b) => a.name.localeCompare(b.name, "fr")).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {(() => {
          const p = byId.get(picked);
          if (!p) return null;
          if (mode === "INFO") return <button type="button" onClick={() => router.push(`/produits/${p.id}`)} className="h-14 rounded-xl bg-accent px-5 text-[16px] font-semibold text-white active:opacity-90">Ouvrir la fiche</button>;
          return (
            <>
              {p.packUnits > 1 && p.packUnits !== p.unitFactor && (
                <button type="button" onClick={() => addManual(p, "pack")} className="h-14 rounded-xl bg-accent px-4 text-[16px] font-semibold text-white active:opacity-90">
                  + 1 {p.pack} <span className="font-normal opacity-80">({fmt(p.packUnits / p.unitFactor)} {p.unitLabel})</span>
                </button>
              )}
              <button type="button" onClick={() => addManual(p, "unit")} className="h-14 rounded-xl border border-accent px-4 text-[16px] font-semibold text-accent active:bg-accent-soft">+ 1 {one(p.unitLabel)}</button>
            </>
          );
        })()}
      </div>
      {camError && <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-[16px] text-warn">{camError}</p>}
      {cam && (
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video ref={video} playsInline muted className="mx-auto max-h-[38dvh] w-full object-cover" />
          <div className="pointer-events-none absolute inset-x-[12%] top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" />
          <p className="absolute inset-x-0 bottom-2 text-center text-[15px] text-white/90">Placez le code-barres sur la ligne rouge</p>
        </div>
      )}

      {msg && <p role="status" className={cn("rounded-xl px-4 py-3 text-[16px] font-medium", msg.ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>{msg.text}</p>}

      <div className={cn("overflow-hidden rounded-2xl border border-line bg-surface", mode === "INFO" && "hidden")}>
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-[16px] text-muted">
{mode === "IN" ? "Scannez chaque pack ou article reçu." : mode === "MOVE" ? "Scannez chaque produit qui change de lieu." : "Scannez ce qui part en cuisine ou au bar."} Chaque scan s'ajoute ici.
          </p>
        ) : (
          <ul>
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
      {mode !== "INFO" && (
        <button type="button" disabled={rows.length === 0 || pending || (mode === "MOVE" && (!from || !to || from === to))} onClick={save} className="h-16 w-full rounded-xl bg-accent text-[20px] font-semibold text-white active:opacity-90 disabled:opacity-40">
          {pending ? "Enregistrement…" : mode === "IN" ? "Valider l'entrée en stock" : mode === "MOVE" ? (from && to ? `Déplacer vers « ${places.find((p) => p.id === to)?.name ?? ""} »` : "Choisissez le départ et l'arrivée") : "Valider la sortie du stock"}
        </button>
      )}
      {mode === "IN" && <p className="text-[14px] text-muted">L'entrée est valorisée au coût moyen du produit. Pour enregistrer le prix payé, utilisez « Achat rapide ».</p>}

      <KnownCodes codes={codes} byId={byId} onRemove={(id) => { setCodes((cs) => cs.filter((c) => c.id !== id)); setLines((ls) => ls.filter((l) => l.codeId !== id)); }} />

      {unknown && (
        <NewCode
          code={unknown} products={products}
          onCancel={() => setUnknown(null)}
          onSaved={(c) => { setCodes((cs) => [...cs, c]); setUnknown(null); addScan(c.id); playSound("scan"); }}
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

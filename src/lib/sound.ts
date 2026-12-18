/**
 * Short sounds for the till and the scanner, made in the browser (no sound files).
 * Browsers keep sound off until the page is touched once: call unlockSound from a touch.
 */
let audio: AudioContext | null = null;

export function unlockSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch { /* no sound on this device */ }
}

type Tone = { f: number; at: number; len: number; vol?: number; type?: OscillatorType };

const SOUNDS: Record<"scan" | "unknown" | "add" | "remove" | "order", Tone[]> = {
  /** Shop scanner: one short high beep. */
  scan: [{ f: 2700, at: 0, len: 0.09, type: "square" }],
  /** Two low tones: code not recognised. */
  unknown: [{ f: 440, at: 0, len: 0.14, type: "square" }, { f: 330, at: 0.18, len: 0.2, type: "square" }],
  /** Till: an item goes on the ticket. */
  add: [{ f: 1800, at: 0, len: 0.06, vol: 0.25, type: "square" }],
  /** Till: an item comes off the ticket. */
  remove: [{ f: 900, at: 0, len: 0.06, vol: 0.2, type: "square" }],
  /** Till: a new order from the customer tablet. */
  order: [{ f: 880, at: 0, len: 0.16, vol: 0.4 }, { f: 1320, at: 0.2, len: 0.22, vol: 0.4 }],
};

export function playSound(kind: keyof typeof SOUNDS) {
  if (kind === "scan") navigator.vibrate?.(50);
  if (kind === "unknown") navigator.vibrate?.([80, 60, 80]);
  if (!audio || audio.state !== "running") return;
  for (const t of SOUNDS[kind]) {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = t.type ?? "sine";
    o.frequency.value = t.f;
    const vol = t.vol ?? 0.35;
    const t0 = audio.currentTime + t.at;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
    g.gain.setValueAtTime(vol, t0 + t.len - 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + t.len);
    o.connect(g).connect(audio.destination);
    o.start(t0);
    o.stop(t0 + t.len + 0.02);
  }
}

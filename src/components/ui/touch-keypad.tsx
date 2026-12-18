"use client";

import { Delete } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Pavé numérique à l'écran pour les écrans tactiles.
 * Appears when a number field is touched with a finger or a pen, and stops
 * the system keyboard from covering the page. With a mouse and a real
 * keyboard nothing changes.
 */

type Field = HTMLInputElement;
const isNumberField = (el: EventTarget | null): el is Field =>
  el instanceof HTMLInputElement && !el.readOnly && !el.disabled && ["decimal", "numeric"].includes(el.dataset.pad ?? el.getAttribute("inputmode") ?? "");

function setValue(el: Field, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function TouchKeypad() {
  const [field, setField] = useState<Field | null>(null);
  const touch = useRef(false);
  const fresh = useRef(false);

  const release = useCallback((el: Field) => {
    if (el.dataset.pad) { el.setAttribute("inputmode", el.dataset.pad); delete el.dataset.pad; }
  }, []);

  useEffect(() => {
    const onPointer = (e: PointerEvent) => { touch.current = e.pointerType !== "mouse"; };
    const onFocus = (e: FocusEvent) => {
      if (!touch.current || !isNumberField(e.target)) return;
      const el = e.target;
      // Remember the real mode, then tell the system not to open its own keyboard.
      if (!el.dataset.pad) { el.dataset.pad = el.getAttribute("inputmode")!; el.setAttribute("inputmode", "none"); }
      fresh.current = true;
      setField(el);
      setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
    };
    const onBlur = (e: FocusEvent) => {
      if (isNumberField(e.target)) release(e.target);
      setField((cur) => (cur === e.target ? null : cur));
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
    };
  }, [release]);

  // Room under the page so the last fields can scroll above the pad.
  useEffect(() => {
    document.body.style.paddingBottom = field ? "340px" : "";
    return () => { document.body.style.paddingBottom = ""; };
  }, [field]);

  if (!field) return null;
  const decimal = field.dataset.pad === "decimal";

  const press = (k: string) => {
    // The first key after touching a field replaces what was there, like a calculator.
    const cur = fresh.current ? "" : field.value;
    fresh.current = false;
    if (k === "back") return setValue(field, field.value.slice(0, -1));
    if (k === "clear") return setValue(field, "");
    if (k === ",") return setValue(field, cur.includes(",") || cur.includes(".") ? cur : (cur || "0") + ",");
    setValue(field, cur + k);
  };
  const next = () => {
    const all = [...document.querySelectorAll<HTMLInputElement>("input")].filter((el) => isNumberField(el) && el.offsetParent !== null);
    const target = all[all.indexOf(field) + 1];
    if (target) target.focus(); else field.blur();
  };

  const key = "grid h-16 place-items-center rounded-xl border border-line bg-surface text-[24px] font-medium text-ink active:bg-subtle select-none";
  // preventDefault on pointerdown keeps the focus in the field.
  const hold = (fn: () => void) => ({ onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); fn(); } });

  return (
    <div role="group" aria-label="Pavé numérique" className="fixed inset-x-0 bottom-0 z-[70] border-t border-line bg-canvas p-3 shadow-pop print:hidden sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[340px] sm:rounded-2xl sm:border">
      <div className="grid grid-cols-4 gap-2">
        {["7", "8", "9"].map((k) => <button type="button" key={k} className={key} {...hold(() => press(k))}>{k}</button>)}
        <button type="button" aria-label="Effacer le dernier chiffre" className={key} {...hold(() => press("back"))}><Delete className="size-6" /></button>
        {["4", "5", "6"].map((k) => <button type="button" key={k} className={key} {...hold(() => press(k))}>{k}</button>)}
        <button type="button" className={`${key} text-[15px]`} {...hold(() => press("clear"))}>Vider</button>
        {["1", "2", "3"].map((k) => <button type="button" key={k} className={key} {...hold(() => press(k))}>{k}</button>)}
        <button type="button" className={`${key} text-[15px]`} {...hold(next)}>Suivant</button>
        <button type="button" className={`${key} col-span-2`} {...hold(() => press("0"))}>0</button>
        {decimal ? <button type="button" className={key} {...hold(() => press(","))}>,</button> : <span />}
        <button type="button" className={`${key} border-accent bg-accent text-[17px] font-semibold text-white active:bg-accent`} {...hold(() => field.blur())}>OK</button>
      </div>
    </div>
  );
}

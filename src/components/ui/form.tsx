"use client";

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/cn";


export function Field({ label, error, hint, children, className, group }: { label: string; error?: string; hint?: string; children: ReactNode; className?: string; /** For a set of radios: a group, not a label wrapping other labels. */ group?: boolean }) {
  const body = (
    <>
      <span className="mb-1.5 block text-[15px] font-medium text-ink-2">{label}</span>
      {children}
      {error ? <span className="mt-1.5 block text-[14px] text-bad">{error}</span> : hint ? <span className="mt-1.5 block text-[14px] text-muted">{hint}</span> : null}
    </>
  );
  return group ? (
    <div role="radiogroup" aria-label={label} className={cn("block", className)}>{body}</div>
  ) : (
    <label className={cn("block", className)}>{body}</label>
  );
}

/** Right-hand side panel for contextual create/edit forms. */
export function SidePanel({ open, onClose, title, description, children }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  // A sheet: a scoped task over the page. Centred on a tablet, rising from the bottom edge on a phone.
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <button aria-label="Fermer" className="animate-fade absolute inset-0 bg-black/30" onClick={onClose} />
      <aside role="dialog" aria-modal aria-label={title} className="animate-sheet relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] bg-surface shadow-pop sm:max-w-[540px] sm:rounded-[24px]">
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
          <div className="min-w-0">
            <h2 className="font-[family-name:var(--font-display)] text-[20px] font-bold tracking-[-0.015em]">{title}</h2>
            {description && <p className="mt-0.5 text-[15px] leading-snug text-muted">{description}</p>}
          </div>
          <button onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-full bg-fill text-ink-2 hover:bg-fill-strong active:bg-fill-strong" aria-label="Fermer">
            <X className="size-5" strokeWidth={2.25} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-5 pt-2">{children}</div>
      </aside>
    </div>
  );
}

/** Lightweight toast — success/error feedback after an action. */
export function Toast({ message, tone, onDone }: { message: string; tone: "ok" | "bad"; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3500);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div role="status" className="animate-rise fixed inset-x-4 bottom-24 z-[60] mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-full bg-night px-5 py-3 text-[15px] font-medium text-white shadow-pop lg:bottom-8">
      <span className={cn("size-2 shrink-0 rounded-full", tone === "ok" ? "bg-[#30d158]" : "bg-[#ff453a]")} />
      {message}
    </div>
  );
}

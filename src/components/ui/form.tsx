"use client";

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export const inputCls =
  "h-11 w-full rounded-lg border border-line bg-surface px-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-faint hover:border-line-strong focus:border-accent focus:ring-2 focus:ring-accent/15 aria-[invalid=true]:border-bad";

export function Field({ label, error, hint, children, className, group }: { label: string; error?: string; hint?: string; children: ReactNode; className?: string; /** For a set of radios: a group, not a label wrapping other labels. */ group?: boolean }) {
  const body = (
    <>
      <span className="mb-1.5 block text-[14px] font-medium text-ink-2">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-[13.5px] text-bad">{error}</span> : hint ? <span className="mt-1 block text-[13.5px] text-faint">{hint}</span> : null}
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
  return (
    <div className="fixed inset-0 z-50">
      <button aria-label="Fermer" className="absolute inset-0 bg-ink/20" onClick={onClose} />
      <aside role="dialog" aria-modal aria-label={title} className="animate-rise absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col border-l border-line bg-surface shadow-pop">
        <div className="flex items-start justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-[14px] text-muted">{description}</p>}
          </div>
          <button onClick={onClose} className="grid size-7 place-items-center rounded-md text-muted hover:bg-subtle" aria-label="Fermer">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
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
    <div role="status" className="animate-rise fixed bottom-5 right-5 z-[60] flex items-center gap-2.5 rounded-lg border border-line bg-ink px-4 py-2.5 text-[15px] text-white shadow-pop">
      <span className={cn("size-1.5 rounded-full", tone === "ok" ? "bg-ok" : "bg-bad")} />
      {message}
    </div>
  );
}

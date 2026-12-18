"use client";

import { useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui/primitives";
import type { FormState } from "@/server/form";

/** A full-page form (order lines, count sheet…) with its result shown next to the button. */
export function PageForm({ action, submit, children, hidden, secondary, readOnly }: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  submit: string;
  children: ReactNode;
  hidden?: Record<string, string>;
  secondary?: ReactNode;
  /** Nothing left to submit: show the content without the action bar. */
  readOnly?: boolean;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, null);
  return (
    <form action={formAction} noValidate>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      {!readOnly && <div className="sticky bottom-16 z-10 mt-5 flex print:hidden flex-wrap items-center justify-end gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-5 py-3 shadow-pop md:bottom-4">
        {state && <p role={state.ok ? "status" : "alert"} className={state.ok ? "mr-auto text-[14px] text-ok" : "mr-auto text-[14px] text-bad"}>{state.message}</p>}
        {secondary}
        <Button type="submit" variant="primary" disabled={pending}>{pending ? "Enregistrement…" : submit}</Button>
      </div>}
    </form>
  );
}

export function PrintButton({ label = "Imprimer ou PDF" }: { label?: string }) {
  return <Button type="button" onClick={() => window.print()}>{label}</Button>;
}

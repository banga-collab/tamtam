"use client";

import { useActionState, useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/primitives";
import { SidePanel, Toast } from "@/components/ui/form";
import { keepOnError } from "@/components/ui/page-form";
import type { FormState } from "@/server/form";

type Action = (s: FormState, f: FormData) => Promise<FormState>;
type Variant = "primary" | "secondary" | "ghost" | "danger";

/** One form in a side panel: opens, submits, shows errors in place, closes with a toast on success. */
export function PanelForm({
  label, icon, variant = "secondary", size = "md", title, description, action, submit, children, hidden,
}: {
  label: ReactNode;
  icon?: ReactNode;
  variant?: Variant;
  size?: "sm" | "md";
  title: string;
  description?: string;
  action: Action;
  submit: string;
  /** Hidden fields sent with the form (ids…). */
  hidden?: Record<string, string>;
  children: (ctx: { err: Record<string, string>; v: Record<string, string> }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Each opening starts from a clean form: an old error must not come back.
  const [round, setRound] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const done = useCallback(() => setToast(null), []);
  const close = useCallback(() => setOpen(false), []);
  const success = useCallback((message: string) => { setOpen(false); setToast(message); }, []);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => { setRound((r) => r + 1); setOpen(true); }}>{icon}{label}</Button>
      <SidePanel open={open} onClose={close} title={title} description={description}>
        <PanelBody key={round} action={action} submit={submit} hidden={hidden} onClose={close} onSuccess={success}>{children}</PanelBody>
      </SidePanel>
      {toast && <Toast message={toast} tone="ok" onDone={done} />}
    </>
  );
}

export function PanelBody({ action, submit, hidden, children, onClose, onSuccess }: {
  action: Action; submit: string; hidden?: Record<string, string>;
  children: (ctx: { err: Record<string, string>; v: Record<string, string> }) => ReactNode;
  onClose: () => void; onSuccess: (message: string) => void;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, null);
  useEffect(() => {
    if (state?.ok) onSuccess(state.message);
  }, [state, onSuccess]);
  const failed = state && !state.ok ? state : null;
  return (
    <form onSubmit={keepOnError(formAction)} className="space-y-5" noValidate>
      {hidden && Object.entries(hidden).map(([k, val]) => <input key={k} type="hidden" name={k} value={val} />)}
      {children({ err: failed?.errors ?? {}, v: failed?.values ?? {} })}
      {failed && <p role="alert" className="rounded-lg bg-bad-soft px-3.5 py-2.5 text-[14px] text-bad">{failed.message}</p>}
      <div className="flex justify-end gap-2 border-t border-line pt-5">
        <Button type="button" onClick={onClose}>Annuler</Button>
        <Button type="submit" variant="primary" disabled={pending}>{pending ? "Enregistrement…" : submit}</Button>
      </div>
    </form>
  );
}

/** A button that runs one server action, with an optional "are you sure?" step. Shows the result as a toast. */
export function ActionButton({
  action, label, icon, confirm, variant = "secondary", size = "sm",
}: {
  action: () => Promise<FormState>;
  label: ReactNode;
  icon?: ReactNode;
  /** Question shown before running, e.g. "Annuler ce mouvement ?" */
  confirm?: string;
  variant?: Variant;
  size?: "sm" | "md";
}) {
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<FormState>(null);
  const done = useCallback(() => setResult(null), []);
  const run = () =>
    start(async () => {
      setAsking(false);
      setResult(await action());
    });
  return (
    <>
      {asking ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="text-[14px] text-ink-2">{confirm}</span>
          <Button size="sm" variant="danger" onClick={run}>Oui</Button>
          <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Non</Button>
        </span>
      ) : (
        <Button variant={variant} size={size} disabled={pending} onClick={() => (confirm ? setAsking(true) : run())}>
          {icon}{pending ? "…" : label}
        </Button>
      )}
      {result && <Toast message={result.message} tone={result.ok ? "ok" : "bad"} onDone={done} />}
    </>
  );
}

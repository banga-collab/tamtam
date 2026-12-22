"use client";

import { Pencil, Plus } from "lucide-react";
import { useActionState } from "react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PanelForm } from "@/components/ui/panel-form";
import { Button } from "@/components/ui/primitives";
import type { FormState } from "@/server/form";
import { addListItem, renameListItem, startWithRealData } from "./actions";

type Kind = "location" | "category" | "expense";

export function AddItem({ kind, title }: { kind: Kind; title: string }) {
  return (
    <PanelForm label="Ajouter" icon={<Plus className="size-4" />} size="sm" title={title} action={addListItem} submit="Ajouter" hidden={{ kind }}>
      {({ err, v }) => <Field label="Nom" error={err.name}><input name="name" defaultValue={v.name} className={inputCls} aria-invalid={!!err.name} autoFocus /></Field>}
    </PanelForm>
  );
}

export function RenameItem({ kind, id, name }: { kind: Kind; id: string; name: string }) {
  return (
    <PanelForm label="Renommer" icon={<Pencil className="size-3.5" />} variant="ghost" size="sm" title={`Renommer « ${name} »`} action={renameListItem} submit="Enregistrer" hidden={{ kind, id }}>
      {({ err, v }) => <Field label="Nom" error={err.name}><input name="name" defaultValue={v.name ?? name} className={inputCls} aria-invalid={!!err.name} autoFocus /></Field>}
    </PanelForm>
  );
}

export function StartReal() {
  const [state, action, pending] = useActionState<FormState, FormData>(startWithRealData, null);
  return (
    <form action={action} className="mt-4 flex flex-wrap items-end gap-3">
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-medium text-ink-2">Pour confirmer, tapez EFFACER</span>
        <input name="confirm" autoComplete="off" className={cn(inputCls, "w-48")} />
      </label>
      <Button type="submit" variant="danger" className="border border-bad/30" disabled={pending}>{pending ? "Effacement…" : "Tout effacer et commencer"}</Button>
      {state && !state.ok && <p role="alert" className="w-full text-[15px] text-bad">{state.message}</p>}
    </form>
  );
}

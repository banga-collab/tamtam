"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useActionState, useCallback, useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/primitives";
import { Field, SidePanel, Toast } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PanelForm } from "@/components/ui/panel-form";
import { createExpense, createRecurring, deleteExpense, updateExpense, type FormState } from "./actions";

export function AddExpense({ categories, defaultDate }: { categories: { id: string; name: string }[]; defaultDate: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(createExpense, null);
  const [toast, setToast] = useState<string | null>(null);
  const done = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (state?.ok) {
      setOpen(false);
      setToast(state.message);
    }
  }, [state]);

  const err = state && !state.ok ? state.errors ?? {} : {};
  const v = state && !state.ok ? state.values ?? {} : {};
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Plus className="size-4" /> Ajouter une charge
      </Button>
      <SidePanel open={open} onClose={() => setOpen(false)} title="Nouvelle charge" description="Loyer, facture, gaz, petite dépense…">
        <form action={action} className="space-y-4" noValidate>
          <Field label="Libellé" error={err.label}>
            <input name="label" defaultValue={v.label} className={inputCls} placeholder="Ex. 2 bouteilles de gaz" aria-invalid={!!err.label} autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Montant (MAD)" error={err.amount}>
              <input name="amount" defaultValue={v.amount} inputMode="decimal" className={cn(inputCls, "num")} placeholder="0,00" aria-invalid={!!err.amount} />
            </Field>
            <Field label="Date" error={err.expenseDate}>
              <input name="expenseDate" type="date" defaultValue={v.expenseDate ?? defaultDate} className={inputCls} />
            </Field>
          </div>
          <Field label="Catégorie" error={err.categoryId}>
            <select key={v.categoryId ?? "c"} name="categoryId" className={inputCls} defaultValue={v.categoryId ?? ""} aria-invalid={!!err.categoryId}>
              <option value="" disabled>Choisir…</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Équipement réparé ou entretenu (facultatif)" error={err.maintenanceItem} hint="Pour une maintenance. Écrivez librement : Machine à café, Frigo, Plomberie…">
            <input name="maintenanceItem" list="maintenance-items" defaultValue={v.maintenanceItem} maxLength={60} autoComplete="off" className={inputCls} placeholder="Ex. Machine à café" />
          </Field>
          <Field group label="Type" hint="Une charge mensuelle est répartie sur tous les jours du mois dans le résultat quotidien.">
            <div className="grid grid-cols-3 gap-1.5">
              {[["ONE_OFF", "Ponctuelle"], ["DAILY", "Quotidienne"], ["MONTHLY", "Mensuelle"]].map(([v, l], i) => (
                <label key={v} className="flex h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line text-[15px] has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent-ink">
                  <input type="radio" name="frequency" value={v} defaultChecked={i === 0} className="sr-only" />
                  {l}
                </label>
              ))}
            </div>
          </Field>
          <Field label="Paiement">
            <select name="paymentMethod" className={inputCls} defaultValue="CASH">
              <option value="CASH">Espèces</option>
              <option value="CARD">Carte</option>
              <option value="TRANSFER">Virement</option>
              <option value="CHEQUE">Chèque</option>
            </select>
          </Field>
          {state && !state.ok && <p className="rounded-[10px] bg-bad-soft px-3 py-2 text-[15px] text-bad">{state.message}</p>}
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button type="button" onClick={() => setOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer la charge"}</Button>
          </div>
        </form>
      </SidePanel>
      {toast && <Toast message={toast} tone="ok" onDone={done} />}
    </>
  );
}

export function DeleteExpense({ id, label }: { id: string; label: string }) {
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<string | null>(null);
  const done = useCallback(() => setToast(null), []);
  return (
    <>
      <button
        disabled={pending}
        onClick={() => {
          if (!confirm(`Supprimer la charge « ${label} » ?\nCette action est enregistrée dans le journal d'audit.`)) return;
          start(async () => {
            const r = await deleteExpense(id);
            setToast(r?.message ?? null);
          });
        }}
        className="grid size-11 place-items-center rounded-xl text-faint transition hover:bg-bad-soft hover:text-bad disabled:opacity-40"
        aria-label={`Supprimer ${label}`}
      >
        <Trash2 className="size-4" />
      </button>
      {toast && <Toast message={toast} tone="ok" onDone={done} />}
    </>
  );
}

const PAY: [string, string][] = [["CASH", "Espèces"], ["CARD", "Carte"], ["TRANSFER", "Virement"], ["CHEQUE", "Chèque"]];

export function EditExpense({ e, categories }: { e: { id: string; label: string; amount: string; expenseDate: string; categoryId: string; frequency: string; paymentMethod: string; maintenanceItem: string | null }; categories: { id: string; name: string }[] }) {
  return (
    <PanelForm label={<span className="sr-only xl:not-sr-only">Modifier</span>} icon={<Pencil className="size-4" />} variant="ghost" size="sm" title="Modifier la charge" action={updateExpense} submit="Enregistrer" hidden={{ expenseId: e.id }}>
      {({ err, v }) => (
        <>
          <Field label="Libellé" error={err.label}>
            <input name="label" defaultValue={v.label ?? e.label} className={inputCls} aria-invalid={!!err.label} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Montant (MAD)" error={err.amount}>
              <input name="amount" defaultValue={v.amount ?? e.amount} inputMode="decimal" className={cn(inputCls, "num")} aria-invalid={!!err.amount} />
            </Field>
            <Field label="Date" error={err.expenseDate}>
              <input name="expenseDate" type="date" defaultValue={v.expenseDate ?? e.expenseDate} className={inputCls} />
            </Field>
          </div>
          <Field label="Catégorie" error={err.categoryId}>
            <select name="categoryId" defaultValue={v.categoryId ?? e.categoryId} className={inputCls}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Équipement réparé ou entretenu (facultatif)" error={err.maintenanceItem} hint="Pour une maintenance. Écrivez librement : Machine à café, Frigo, Plomberie…">
            <input name="maintenanceItem" list="maintenance-items" defaultValue={v.maintenanceItem ?? e.maintenanceItem ?? ""} maxLength={60} autoComplete="off" className={inputCls} placeholder="Ex. Machine à café" />
          </Field>
          <Field label="Type">
            <select name="frequency" defaultValue={v.frequency ?? (e.frequency === "WEEKLY" ? "ONE_OFF" : e.frequency)} className={inputCls}>
              <option value="ONE_OFF">Ponctuelle</option>
              <option value="DAILY">Quotidienne</option>
              <option value="MONTHLY">Mensuelle (répartie sur le mois)</option>
            </select>
          </Field>
          <Field label="Paiement">
            <select name="paymentMethod" defaultValue={v.paymentMethod ?? e.paymentMethod} className={inputCls}>
              {PAY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        </>
      )}
    </PanelForm>
  );
}

export function AddRecurring({ categories }: { categories: { id: string; name: string }[] }) {
  return (
    <PanelForm label="Ajouter" icon={<Plus className="size-4" />} size="sm" title="Charge automatique" description="Loyer, abonnement… ajoutée toute seule chaque mois." action={createRecurring} submit="Enregistrer">
      {({ err, v }) => (
        <>
          <Field label="Libellé" error={err.label}>
            <input name="label" defaultValue={v.label} className={inputCls} placeholder="Ex. Loyer du local" aria-invalid={!!err.label} autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Montant (MAD)" error={err.amount}>
              <input name="amount" defaultValue={v.amount} inputMode="decimal" className={cn(inputCls, "num")} aria-invalid={!!err.amount} />
            </Field>
            <Field label="Jour du mois" error={err.dayOfMonth}>
              <input name="dayOfMonth" defaultValue={v.dayOfMonth ?? "1"} inputMode="numeric" className={cn(inputCls, "num")} aria-invalid={!!err.dayOfMonth} />
            </Field>
          </div>
          <Field label="Catégorie" error={err.categoryId}>
            <select key={v.categoryId ?? "c"} name="categoryId" defaultValue={v.categoryId ?? ""} className={inputCls} aria-invalid={!!err.categoryId}>
              <option value="" disabled>Choisir…</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </>
      )}
    </PanelForm>
  );
}

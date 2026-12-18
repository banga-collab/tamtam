"use client";

import { Pencil, Plus } from "lucide-react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PanelForm } from "@/components/ui/panel-form";
import { saveSupplier } from "./actions";

export interface SupplierValues { id: string; name: string; contactName: string; phone: string; email: string; paymentTerms: string; leadTimeDays: string; notes: string }

export function SupplierForm({ s }: { s?: SupplierValues }) {
  return (
    <PanelForm
      label={s ? "Modifier" : "Ajouter un fournisseur"} icon={s ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
      variant={s ? "ghost" : "primary"} size={s ? "sm" : "md"} title={s ? `Modifier — ${s.name}` : "Nouveau fournisseur"}
      action={saveSupplier} submit="Enregistrer" hidden={s ? { supplierId: s.id } : undefined}
    >
      {({ err, v }) => (
        <>
          <Field label="Nom" error={err.name}>
            <input name="name" defaultValue={v.name ?? s?.name} className={inputCls} aria-invalid={!!err.name} autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Personne à contacter">
              <input name="contactName" defaultValue={v.contactName ?? s?.contactName} className={inputCls} />
            </Field>
            <Field label="Téléphone">
              <input name="phone" defaultValue={v.phone ?? s?.phone} className={inputCls} />
            </Field>
          </div>
          <Field label="E-mail" error={err.email}>
            <input name="email" type="email" defaultValue={v.email ?? s?.email} className={inputCls} aria-invalid={!!err.email} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Paiement" hint="Comptant, 30 jours…">
              <input name="paymentTerms" defaultValue={v.paymentTerms ?? s?.paymentTerms} className={inputCls} />
            </Field>
            <Field label="Délai de livraison (jours)" error={err.leadTimeDays}>
              <input name="leadTimeDays" defaultValue={v.leadTimeDays ?? s?.leadTimeDays ?? "2"} inputMode="numeric" className={cn(inputCls, "num")} />
            </Field>
          </div>
          <Field label="Remarque">
            <input name="notes" defaultValue={v.notes ?? s?.notes} className={inputCls} />
          </Field>
        </>
      )}
    </PanelForm>
  );
}

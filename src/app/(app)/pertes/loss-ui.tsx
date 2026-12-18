"use client";

import { Plus } from "lucide-react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PanelForm } from "@/components/ui/panel-form";
import { stockOut } from "../produits/actions";

const REASONS: [string, string][] = [["EXPIRED", "Périmé"], ["SPOILED", "Abîmé"], ["OVERPRODUCTION", "Invendu, trop préparé"], ["BROKEN", "Cassé"], ["LOST", "Perdu ou manquant"], ["OTHER", "Autre"]];

/** Déclarer une perte ou une casse : passe par la même sortie de stock que la fiche produit. */
export function AddLoss({ products, label = "Déclarer une perte", only }: { products: { id: string; name: string; unit: string }[]; label?: string; only?: string[] }) {
  const reasons = only ? REASONS.filter(([k]) => only.includes(k)) : REASONS;
  return (
    <PanelForm label={label} icon={<Plus className="size-4" />} variant="primary" title={label} description="Le stock baisse et la perte est chiffrée." action={stockOut} submit="Enregistrer">
      {({ err, v }) => (
        <>
          <Field label="Produit" error={err.productId}>
            <select key={v.productId ?? "p"} name="productId" defaultValue={v.productId ?? ""} className={inputCls} aria-invalid={!!err.productId}>
              <option value="" disabled>Choisir…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}
            </select>
          </Field>
          <Field label="Quantité" error={err.quantity} hint="Dans l'unité indiquée à côté du produit (kg, L ou pièces).">
            <input name="quantity" defaultValue={v.quantity} inputMode="decimal" className={cn(inputCls, "num")} aria-invalid={!!err.quantity} />
          </Field>
          <Field label="Raison" error={err.reason}>
            <select name="reason" defaultValue={v.reason ?? reasons[0][0]} className={inputCls}>
              {reasons.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Remarque (facultatif)">
            <input name="notes" defaultValue={v.notes} className={inputCls} />
          </Field>
        </>
      )}
    </PanelForm>
  );
}

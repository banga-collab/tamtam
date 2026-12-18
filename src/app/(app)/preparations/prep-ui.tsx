"use client";

import { ChefHat, PackagePlus } from "lucide-react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { PanelForm } from "@/components/ui/panel-form";
import { keepInStock, makePreparation } from "./actions";

export function MakePrep({ recipeId, name, unit, factor, batch, needs }: { recipeId: string; name: string; unit: string; factor: number; /** one recipe, in display unit */ batch: string; needs: string[] }) {
  return (
    <PanelForm label="Préparer" icon={<ChefHat className="size-5" />} variant="primary" title={`Préparer — ${name}`} description={`Une recette donne ${batch} ${unit}.`}
      action={makePreparation} submit="Enregistrer" hidden={{ recipeId, factor: String(factor) }}>
      {({ err, v }) => (
        <>
          <Field label={`Quantité préparée (${unit})`} error={err.quantity}>
            <input name="quantity" defaultValue={v.quantity ?? batch} inputMode="decimal" className={`${inputCls} num h-14 text-center text-[22px]`} aria-invalid={!!err.quantity} />
          </Field>
          <div className="rounded-lg bg-subtle px-4 py-3 text-[14px] text-ink-2">
            <p className="mb-1 font-medium">Pour une recette, il sort du stock :</p>
            <ul className="space-y-0.5">{needs.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
        </>
      )}
    </PanelForm>
  );
}

export function KeepPrep({ recipeId, name, edit }: { recipeId: string; name: string; /** already followed: change its settings */ edit?: boolean }) {
  return (
    <PanelForm label={edit ? "Régler" : "Suivre en stock"} icon={<PackagePlus className="size-4" />} title={`${edit ? "Régler" : "Suivre en stock"} — ${name}`}
      description="Quand vous la préparez, elle entre en stock. Les plats qui l'utilisent la prennent dans ce stock."
      action={keepInStock} submit="Enregistrer" hidden={{ recipeId }}>
      {({ err, v }) => (
        <>
          <Field label="Elle se compte en" error={err.unit} group>
            <div className="grid grid-cols-3 gap-2">
              {[["kg", "Kilos"], ["L", "Litres"], ["pc", "Pièces"]].map(([value, label]) => (
                <label key={value} className="flex h-12 cursor-pointer items-center justify-center rounded-lg border border-line text-[15px] has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white">
                  <input type="radio" name="unit" value={value} defaultChecked={(v.unit ?? "kg") === value} className="sr-only" />{label}
                </label>
              ))}
            </div>
          </Field>
          <Field label="Une recette donne combien ?" error={err.quantity} hint="Dans l'unité choisie. Exemple : 2,5 pour 2,5 kg de sauce.">
            <input name="quantity" defaultValue={v.quantity} inputMode="decimal" className={`${inputCls} num h-12 text-[18px]`} aria-invalid={!!err.quantity} />
          </Field>
          <Field label="Se garde combien de jours ? (facultatif)" error={err.shelfLifeDays} hint="Sert à prévenir avant la date limite.">
            <input name="shelfLifeDays" defaultValue={v.shelfLifeDays} inputMode="numeric" className={`${inputCls} num h-12 text-[18px]`} />
          </Field>
        </>
      )}
    </PanelForm>
  );
}

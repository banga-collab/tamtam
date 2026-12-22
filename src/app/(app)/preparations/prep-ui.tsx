"use client";

import { ChefHat, PackagePlus } from "lucide-react";
import { useState } from "react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PanelForm } from "@/components/ui/panel-form";
import { keepInStock, makePreparation } from "./actions";

export interface Need { qty: number; unit: string; name: string }

const num = (s: string) => Number(s.replace(",", ".").trim());
const fmt = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

export function MakePrep({ recipeId, name, unit, factor, batch, needs }: { recipeId: string; name: string; unit: string; factor: number; /** one recipe, in display unit */ batch: string; needs: Need[] }) {
  return (
    <PanelForm label="Préparer" icon={<ChefHat className="size-5" />} variant="primary" title={`Préparer — ${name}`} description={`Une recette donne ${batch} ${unit}.`}
      action={makePreparation} submit="Enregistrer" hidden={{ recipeId, factor: String(factor) }}>
      {({ err, v }) => <PrepFields unit={unit} batch={batch} needs={needs} err={err.quantity} initial={v.quantity ?? batch} />}
    </PanelForm>
  );
}

/** The ingredient list follows the quantity typed: 3 kg of a 2 kg recipe takes 1.5 times each ingredient. */
function PrepFields({ unit, batch, needs, err, initial }: { unit: string; batch: string; needs: Need[]; err?: string; initial: string }) {
  const [typed, setTyped] = useState(initial);
  const ratio = num(typed) / num(batch);
  const ok = Number.isFinite(ratio) && ratio > 0;
  return (
    <>
      <Field label={`Quantité préparée (${unit})`} error={err}>
        <input name="quantity" defaultValue={initial} onInput={(e) => setTyped(e.currentTarget.value)} inputMode="decimal" className={cn(inputCls, "num h-14 text-center text-[22px]")} aria-invalid={!!err} />
      </Field>
      <div className="rounded-xl bg-subtle px-4 py-3 text-[15px] text-ink-2" aria-live="polite">
        <p className="mb-1 font-medium">{ok ? `Pour ${fmt(num(typed))} ${unit}, il sort du stock :` : "Tapez la quantité préparée pour voir les ingrédients."}</p>
        {ok && <ul className="space-y-0.5">{needs.map((n) => <li key={n.name}><span className="num font-medium text-ink">{fmt(n.qty * ratio)} {n.unit}</span> de {n.name}</li>)}</ul>}
      </div>
    </>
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
                <label key={value} className="flex h-12 cursor-pointer items-center justify-center rounded-xl border border-line text-[16px] has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:font-semibold has-[:checked]:text-accent-ink">
                  <input type="radio" name="unit" value={value} defaultChecked={(v.unit ?? "kg") === value} className="sr-only" />{label}
                </label>
              ))}
            </div>
          </Field>
          <Field label="Une recette donne combien ?" error={err.quantity} hint="Dans l'unité choisie. Exemple : 2,5 pour 2,5 kg de sauce.">
            <input name="quantity" defaultValue={v.quantity} inputMode="decimal" className={cn(inputCls, "num h-12 text-[18px]")} aria-invalid={!!err.quantity} />
          </Field>
          <Field label="Se garde combien de jours ? (facultatif)" error={err.shelfLifeDays} hint="Sert à prévenir avant la date limite.">
            <input name="shelfLifeDays" defaultValue={v.shelfLifeDays} inputMode="numeric" className={cn(inputCls, "num h-12 text-[18px]")} />
          </Field>
        </>
      )}
    </PanelForm>
  );
}

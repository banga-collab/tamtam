"use client";

import { Pencil, Plus } from "lucide-react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { PanelForm } from "@/components/ui/panel-form";
import { createRecipe, updateMenuItem } from "./actions";

export function AddRecipe({ categories }: { categories: string[] }) {
  return (
    <PanelForm label="Ajouter" icon={<Plus className="size-4" />} variant="primary" title="Nouveau plat ou préparation" action={createRecipe} submit="Créer">
      {({ err, v }) => (
        <>
          <Field label="Nom" error={err.name}>
            <input name="name" defaultValue={v.name} className={inputCls} placeholder="Ex. Msemen au miel" aria-invalid={!!err.name} autoFocus />
          </Field>
          <Field group label="C'est…">
            <div className="grid grid-cols-2 gap-1.5">
              {[["DISH", "Un plat vendu"], ["SUB", "Une préparation"]].map(([k, l], i) => (
                <label key={k} className="flex h-11 cursor-pointer items-center justify-center rounded-lg border border-line text-[14px] has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
                  <input type="radio" name="kind" value={k} defaultChecked={v.kind ? v.kind === k : i === 0} className="sr-only" />{l}
                </label>
              ))}
            </div>
          </Field>
          <p className="-mt-2 text-[13.5px] text-muted">Une préparation (pâte, sauce) n'est pas vendue seule : elle sert dans d'autres recettes. Laissez alors la famille et le prix vides.</p>
          <Field label="Famille sur la carte" error={err.menuCategory}>
            <input name="menuCategory" defaultValue={v.menuCategory} list="menu-cats" className={inputCls} placeholder="Boissons, Plats…" aria-invalid={!!err.menuCategory} />
            <datalist id="menu-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Prix de vente (MAD)" error={err.sellingPrice}>
            <input name="sellingPrice" defaultValue={v.sellingPrice} inputMode="decimal" className={cn(inputCls, "num")} aria-invalid={!!err.sellingPrice} />
          </Field>
        </>
      )}
    </PanelForm>
  );
}

export function EditMenuItem({ r }: { r: { recipeId: string; name: string; menuCategory: string; sellingPrice: string; isSub: boolean; description?: string | null } }) {
  return (
    <PanelForm label="Modifier" icon={<Pencil className="size-4" />} title={`Modifier — ${r.name}`} action={updateMenuItem} submit="Enregistrer" hidden={{ recipeId: r.recipeId, kind: r.isSub ? "SUB" : "DISH" }}>
      {({ err, v }) => (
        <>
          <Field label="Nom" error={err.name}>
            <input name="name" defaultValue={v.name ?? r.name} className={inputCls} aria-invalid={!!err.name} />
          </Field>
          {r.isSub ? (
            <><input type="hidden" name="menuCategory" value="Préparation" /><input type="hidden" name="sellingPrice" value="0" /></>
          ) : (
            <>
              <Field label="Famille sur la carte" error={err.menuCategory}>
                <input name="menuCategory" defaultValue={v.menuCategory ?? r.menuCategory} className={inputCls} />
              </Field>
              <Field label="Prix de vente (MAD)" error={err.sellingPrice}>
                <input name="sellingPrice" defaultValue={v.sellingPrice ?? r.sellingPrice} inputMode="decimal" className={cn(inputCls, "num")} />
              </Field>
              <Field label="Description pour les clients (facultatif)" error={err.description}>
                <textarea name="description" defaultValue={v.description ?? r.description ?? ""} rows={3} maxLength={200} placeholder="Ex. : œufs brouillés, pain maison, jus d'orange pressé" className={cn(inputCls, "h-auto py-2.5")} />
              </Field>
            </>
          )}
        </>
      )}
    </PanelForm>
  );
}

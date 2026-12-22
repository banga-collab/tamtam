"use client";

import { ArrowLeftRight } from "lucide-react";
import { Field } from "@/components/ui/form";
import { PanelForm } from "@/components/ui/panel-form";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { moveStock } from "./actions";

export interface PlaceLite { id: string; name: string; label: string; quantity: number }

/** Déplacer du stock d'un lieu à un autre : le total ne change pas. */
export function MoveStock({ productId, unitLabel, places, mainId }: { productId: string; unitLabel: string; places: PlaceLite[]; mainId: string | null }) {
  const withStock = places.filter((p) => p.quantity > 0);
  const from = withStock.find((p) => p.id !== mainId) ?? withStock[0];
  return (
    <PanelForm label="Déplacer" icon={<ArrowLeftRight className="size-4" />} title="Déplacer du stock" description="D'un lieu à un autre. Le stock total ne change pas." action={moveStock} submit="Déplacer" hidden={{ productId }}>
      {({ err, v }) => (
        <>
          <Field label="Depuis" error={err.from}>
            <select name="from" defaultValue={v.from ?? from?.id ?? ""} className={inputCls} aria-invalid={!!err.from}>
              <option value="" disabled>Choisir…</option>
              {places.map((p) => <option key={p.id} value={p.id} disabled={!(p.quantity > 0)}>{p.name} · {p.label}</option>)}
            </select>
          </Field>
          <Field label="Vers" error={err.to}>
            <select name="to" defaultValue={v.to ?? (from?.id === mainId ? "" : mainId ?? "")} className={inputCls} aria-invalid={!!err.to}>
              <option value="" disabled>Choisir…</option>
              {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label={`Quantité (${unitLabel})`} error={err.quantity}>
            <input name="quantity" defaultValue={v.quantity} inputMode="decimal" placeholder="0" className={cn(inputCls, "num")} aria-invalid={!!err.quantity} autoFocus />
          </Field>
        </>
      )}
    </PanelForm>
  );
}

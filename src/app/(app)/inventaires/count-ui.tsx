"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/primitives";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import type { FormState } from "@/server/form";
import { newCount } from "./actions";

export function NewCount({ categories, places }: { categories: { id: string; name: string }[]; places: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(newCount, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <select name="categoryId" aria-label="Famille à compter" className={cn(inputCls, "w-56")} defaultValue="">
        <option value="">Tout le stock</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {places.length > 1 && (
        <select name="placeId" aria-label="Lieu à compter" className={cn(inputCls, "w-52")} defaultValue="">
          <option value="">Tous les lieux</option>
          {places.map((p) => <option key={p.id} value={p.id}>{p.name} seulement</option>)}
        </select>
      )}
      <Button type="submit" variant="primary" disabled={pending}>{pending ? "Préparation…" : "Commencer un inventaire"}</Button>
      {state && !state.ok && <p role="alert" className="w-full text-[15px] text-bad">{state.message}</p>}
    </form>
  );
}

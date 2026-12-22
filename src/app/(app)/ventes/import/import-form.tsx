"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/primitives";
import { inputCls } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import type { FormState } from "@/server/form";
import { importSales } from "../actions";

export function ImportForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(importSales, null);
  return (
    <form action={action} className="space-y-4 px-6 py-5">
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-medium text-ink-2">Fichier (.csv ou .txt)</span>
        <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" className="block w-full text-[15px] file:mr-3 file:h-11 file:cursor-pointer file:rounded-[10px] file:border file:border-line file:bg-surface file:px-3 file:text-[15px]" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-medium text-ink-2">Ou collez les lignes ici</span>
        <textarea name="text" rows={8} defaultValue={state && !state.ok ? state.values?.text : ""} placeholder={"18/12/2026;Café au lait;25;15\n18/12/2026;Msemen;12"} className={cn(inputCls, "num h-auto py-2 font-mono text-[14px]")} />
      </label>
      {state && <p role={state.ok ? "status" : "alert"} className={state.ok ? "rounded-xl bg-ok-soft px-3.5 py-2.5 text-[15px] text-ok" : "rounded-xl bg-bad-soft px-3.5 py-2.5 text-[15px] text-bad"}>{state.message}</p>}
      <div className="flex justify-end"><Button type="submit" variant="primary" disabled={pending}>{pending ? "Import en cours…" : "Importer les ventes"}</Button></div>
    </form>
  );
}

"use client";

import { ArrowDownToLine, ArrowUpFromLine, ClipboardCheck, Pencil, Plus, Split } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { PanelBody } from "@/components/ui/panel-form";
import { Button } from "@/components/ui/primitives";
import { Field, SidePanel, Toast } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { createProduct, stockCount, stockIn, stockOut, updateProduct, type FormState } from "./actions";

type Action = (s: FormState, f: FormData) => Promise<FormState>;

/** One form in a side panel: opens, submits, shows errors in place, closes with a toast on success. */
function PanelForm({
  trigger, title, description, action, submit, children,
}: {
  trigger: (open: () => void) => ReactNode;
  title: string;
  description?: string;
  action: Action;
  submit: string;
  children: (ctx: { err: Record<string, string>; v: Record<string, string> }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Each opening starts from a clean form: an old error must not come back.
  const [round, setRound] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const done = useCallback(() => setToast(null), []);
  const close = useCallback(() => setOpen(false), []);
  const success = useCallback((message: string) => { setOpen(false); setToast(message); }, []);
  return (
    <>
      {trigger(() => { setRound((r) => r + 1); setOpen(true); })}
      <SidePanel open={open} onClose={close} title={title} description={description}>
        <PanelBody key={round} action={action} submit={submit} onClose={close} onSuccess={success}>{children}</PanelBody>
      </SidePanel>
      {toast && <Toast message={toast} tone="ok" onDone={done} />}
    </>
  );
}

const num = `${inputCls} num`;

export interface ProductLite {
  id: string;
  name: string;
  purchaseUnit: string;
  /** kg, L or pièces */
  unitLabel: string;
  /** current stock, already in unitLabel */
  current: string;
  lastPackPrice: string;
  /** Storage places, to split an entry. Empty or one place: no split offered. */
  places?: { id: string; name: string }[];
  mainId?: string | null;
}

/** Optional: say where the goods go. What is not given to a place stays in the main one. */
function SplitFields({ p, v }: { p: ProductLite; v: Record<string, string> }) {
  const others = (p.places ?? []).filter((x) => x.id !== p.mainId);
  const [open, setOpen] = useState(() => others.some((x) => v[`s_${x.id}`]) || !!v.d);
  if (others.length === 0) return null;
  const main = p.places?.find((x) => x.id === p.mainId)?.name ?? "lieu principal";
  const row = "flex items-center gap-2";
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[16px] font-semibold ${open ? "bg-accent-soft text-accent-ink" : "bg-fill text-ink-2 active:bg-fill-strong"}`}>
        <Split className="size-5" /> {open ? "Ne pas répartir" : "Répartir entre les lieux"}
      </button>
      {open && (
        <div className="mt-2 space-y-2 rounded-xl bg-subtle p-3">
          {others.map((x) => (
            <label key={x.id} className={row}>
              <span className="min-w-0 flex-1 truncate text-[16px]">{x.name}</span>
              <input name={`s_${x.id}`} defaultValue={v[`s_${x.id}`]} inputMode="decimal" placeholder="0" aria-label={`Quantité pour ${x.name} (${p.unitLabel})`} className={`${inputCls} num !w-28 shrink-0 bg-surface text-right`} />
              <span className="w-10 shrink-0 text-[15px] text-muted">{p.unitLabel}</span>
            </label>
          ))}
          <label className={row}>
            <span className="min-w-0 flex-1 text-[16px]">Consommé tout de suite</span>
            <input name="d" defaultValue={v.d} inputMode="decimal" placeholder="0" aria-label={`Quantité consommée tout de suite (${p.unitLabel})`} className={`${inputCls} num !w-28 shrink-0 bg-surface text-right`} />
            <span className="w-10 shrink-0 text-[15px] text-muted">{p.unitLabel}</span>
          </label>
          <p className="border-t border-line pt-2 text-[15px] text-ink-2">Le reste va dans « {main} ».</p>
        </div>
      )}
    </div>
  );
}

const REASONS: [string, string][] = [
  ["USED", "Utilisé en cuisine ou au nettoyage"],
  ["EXPIRED", "Périmé"],
  ["SPOILED", "Abîmé"],
  ["OVERPRODUCTION", "Invendu, trop préparé"],
  ["BROKEN", "Cassé"],
  ["LOST", "Perdu ou manquant"],
  ["OTHER", "Autre"],
];

export function StockActions({ p }: { p: ProductLite }) {
  return (
    <div className="flex flex-wrap gap-2">
      <PanelForm
        trigger={(open) => <Button variant="primary" onClick={open}><ArrowDownToLine className="size-4" /> Entrée</Button>}
        title={`Entrée — ${p.name}`} description="Vous avez reçu ou acheté ce produit." action={stockIn} submit="Enregistrer l'entrée"
      >
        {({ err, v }) => (
          <>
            <input type="hidden" name="productId" value={p.id} />
            <Field label={`Combien de « ${p.purchaseUnit} » ?`} error={err.packs} hint="Le logiciel calcule lui-même la quantité en stock.">
              <input name="packs" defaultValue={v.packs} inputMode="decimal" className={num} placeholder="Ex. 5" aria-invalid={!!err.packs} autoFocus />
            </Field>
            <Field label={`Prix d'un « ${p.purchaseUnit} » (MAD)`} error={err.pricePerPack}>
              <input name="pricePerPack" defaultValue={v.pricePerPack ?? p.lastPackPrice} inputMode="decimal" className={num} aria-invalid={!!err.pricePerPack} />
            </Field>
            <SplitFields p={p} v={v} />
            <Field label="Numéro du bon de livraison (facultatif)">
              <input name="reference" defaultValue={v.reference} className={inputCls} />
            </Field>
          </>
        )}
      </PanelForm>

      <PanelForm
        trigger={(open) => <Button onClick={open}><ArrowUpFromLine className="size-4" /> Sortie</Button>}
        title={`Sortie — ${p.name}`} description={`En stock : ${p.current}`} action={stockOut} submit="Enregistrer la sortie"
      >
        {({ err, v }) => (
          <>
            <input type="hidden" name="productId" value={p.id} />
            <Field label={`Quantité (${p.unitLabel})`} error={err.quantity}>
              <input name="quantity" defaultValue={v.quantity} inputMode="decimal" className={num} aria-invalid={!!err.quantity} autoFocus />
            </Field>
            <Field group label="Pourquoi ?" error={err.reason}>
              <div className="space-y-1.5">
                {REASONS.map(([value, label]) => (
                  <label key={value} className="flex h-11 cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 text-[16px] has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
                    <input type="radio" name="reason" value={value} defaultChecked={v.reason === value} className="size-4 accent-[#0f7b5f]" />
                    {label}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Remarque (facultatif)">
              <input name="notes" defaultValue={v.notes} className={inputCls} />
            </Field>
          </>
        )}
      </PanelForm>

      <PanelForm
        trigger={(open) => <Button onClick={open}><ClipboardCheck className="size-4" /> Corriger</Button>}
        title={`Corriger le stock — ${p.name}`} description={`Le logiciel pense qu'il y a ${p.current}.`} action={stockCount} submit="Corriger le stock"
      >
        {({ err, v }) => (
          <>
            <input type="hidden" name="productId" value={p.id} />
            <Field label={`Combien en avez-vous compté ? (${p.unitLabel})`} error={err.counted} hint="Seule la différence est enregistrée. L'historique reste intact.">
              <input name="counted" defaultValue={v.counted} inputMode="decimal" className={num} aria-invalid={!!err.counted} autoFocus />
            </Field>
            <Field label="Remarque (facultatif)">
              <input name="notes" defaultValue={v.notes} className={inputCls} placeholder="Ex. comptage du soir" />
            </Field>
          </>
        )}
      </PanelForm>
    </div>
  );
}

export function AddProduct({ categories, suppliers }: { categories: { id: string; name: string }[]; suppliers: { id: string; name: string }[] }) {
  const [measure, setMeasure] = useState("g");
  const unit = measure === "g" ? "kg" : measure === "ml" ? "L" : "pièces";
  return (
    <PanelForm
      trigger={(open) => <Button variant="primary" onClick={open}><Plus className="size-4" /> Ajouter un produit</Button>}
      title="Nouveau produit" action={createProduct} submit="Ajouter le produit"
    >
      {({ err, v }) => (
        <>
          <Field label="Nom du produit" error={err.name}>
            <input name="name" defaultValue={v.name} className={inputCls} placeholder="Ex. Farine de blé" aria-invalid={!!err.name} autoFocus />
          </Field>
          <Field label="Famille" error={err.categoryId}>
            <select key={v.categoryId ?? "c"} name="categoryId" defaultValue={v.categoryId ?? ""} className={inputCls} aria-invalid={!!err.categoryId}>
              <option value="" disabled>Choisir…</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field group label="Comment le comptez-vous ?" error={err.measure}>
            <div className="grid grid-cols-3 gap-1.5">
              {[["g", "Au poids (kg)"], ["ml", "Au volume (L)"], ["pc", "À la pièce"]].map(([value, label]) => (
                <label key={value} className="flex h-11 cursor-pointer items-center justify-center rounded-xl border border-line text-[15px] has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:font-semibold has-[:checked]:text-accent-ink">
                  <input type="radio" name="measure" value={value} checked={measure === value} onChange={() => setMeasure(value)} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vous l'achetez par…" error={err.purchaseUnitLabel}>
              <input name="purchaseUnitLabel" defaultValue={v.purchaseUnitLabel} className={inputCls} placeholder="Sac, Carton, Bidon…" aria-invalid={!!err.purchaseUnitLabel} />
            </Field>
            <Field label={`…qui contient (${unit})`} error={err.perPack}>
              <input name="perPack" defaultValue={v.perPack} inputMode="decimal" className={num} placeholder={measure === "pc" ? "Ex. 24" : "Ex. 25"} aria-invalid={!!err.perPack} />
            </Field>
          </div>
          <Field label="Prix d'achat de ce colis (MAD)" error={err.pricePerPack}>
            <input name="pricePerPack" defaultValue={v.pricePerPack} inputMode="decimal" className={num} aria-invalid={!!err.pricePerPack} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`En stock aujourd'hui (${unit})`} error={err.initial}>
              <input name="initial" defaultValue={v.initial ?? "0"} inputMode="decimal" className={num} />
            </Field>
            <Field label={`Alerter en dessous de (${unit})`} error={err.minStock}>
              <input name="minStock" defaultValue={v.minStock ?? "0"} inputMode="decimal" className={num} />
            </Field>
          </div>
          <Field label="Fournisseur habituel (facultatif)">
            <select key={v.supplierId ?? "s"} name="supplierId" defaultValue={v.supplierId ?? ""} className={inputCls}>
              <option value="">Aucun</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-3.5 py-3 text-[15px]">
            <input type="checkbox" name="equipment" defaultChecked={!!v.equipment} className="mt-1 size-4 accent-[#0f7b5f]" />
            <span>
              <span className="block font-medium text-ink">C'est du matériel réutilisable</span>
              <span className="text-muted">Tasses, verres, assiettes : le stock ne baisse pas à chaque vente, seulement en cas de casse ou de perte.</span>
            </span>
          </label>
        </>
      )}
    </PanelForm>
  );
}

export function EditProduct({
  p, categories, suppliers,
}: {
  p: { id: string; name: string; categoryId: string; purchaseUnit: string; minStock: string; supplierId: string; unitLabel: string };
  categories: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
}) {
  return (
    <PanelForm
      trigger={(open) => <Button onClick={open}><Pencil className="size-4" /> Modifier</Button>}
      title={`Modifier — ${p.name}`} action={updateProduct} submit="Enregistrer"
    >
      {({ err, v }) => (
        <>
          <input type="hidden" name="productId" value={p.id} />
          <Field label="Nom du produit" error={err.name}>
            <input name="name" defaultValue={v.name ?? p.name} className={inputCls} aria-invalid={!!err.name} />
          </Field>
          <Field label="Famille" error={err.categoryId}>
            <select name="categoryId" defaultValue={v.categoryId ?? p.categoryId} className={inputCls}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Vous l'achetez par…" error={err.purchaseUnitLabel} hint="Seulement le nom du colis. Son contenu ne change pas.">
            <input name="purchaseUnitLabel" defaultValue={v.purchaseUnitLabel ?? p.purchaseUnit} className={inputCls} />
          </Field>
          <Field label={`Alerter en dessous de (${p.unitLabel})`} error={err.minStock}>
            <input name="minStock" defaultValue={v.minStock ?? p.minStock} inputMode="decimal" className={num} />
          </Field>
          <Field label="Fournisseur habituel">
            <select name="supplierId" defaultValue={v.supplierId ?? p.supplierId} className={inputCls}>
              <option value="">Aucun</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </>
      )}
    </PanelForm>
  );
}

"use client";

import { Banknote, HandCoins, Pencil, UserPlus } from "lucide-react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { PanelForm } from "@/components/ui/panel-form";
import { createAdvance, createEmployee, paySalary, updateEmployee } from "./actions";

const num = `${inputCls} num`;

export interface EmployeeValues {
  id: string;
  fullName: string;
  position: string;
  phone: string;
  contractType: string;
  payType: string;
  baseSalary: string;
  hireDate: string;
  isDeclared: boolean;
  dependents: string;
}

function EmployeeFields({ err, v, d }: { err: Record<string, string>; v: Record<string, string>; d: Partial<EmployeeValues> & { hireDate: string } }) {
  return (
    <>
      <Field label="Nom complet" error={err.fullName}>
        <input name="fullName" defaultValue={v.fullName ?? d.fullName} className={inputCls} aria-invalid={!!err.fullName} autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Poste" error={err.position}>
          <input name="position" defaultValue={v.position ?? d.position} className={inputCls} placeholder="Serveur, cuisinier…" aria-invalid={!!err.position} />
        </Field>
        <Field label="Téléphone">
          <input name="phone" defaultValue={v.phone ?? d.phone} className={inputCls} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Contrat">
          <select name="contractType" defaultValue={v.contractType ?? d.contractType ?? "CDI"} className={inputCls}>
            <option value="CDI">CDI</option>
            <option value="CDD">CDD</option>
            <option value="EXTRA">Extra</option>
            <option value="STAGE">Stage</option>
          </select>
        </Field>
        <Field label="Payé">
          <select name="payType" defaultValue={v.payType ?? d.payType ?? "MONTHLY"} className={inputCls}>
            <option value="MONTHLY">Au mois</option>
            <option value="DAILY">À la journée</option>
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Salaire (MAD)" error={err.baseSalary} hint="Par mois, ou par jour travaillé.">
          <input name="baseSalary" defaultValue={v.baseSalary ?? d.baseSalary} inputMode="decimal" className={num} aria-invalid={!!err.baseSalary} />
        </Field>
        <Field label="Date d'embauche" error={err.hireDate}>
          <input name="hireDate" type="date" defaultValue={v.hireDate ?? d.hireDate} className={inputCls} />
        </Field>
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-3.5 py-3 text-[15px]">
        <input type="checkbox" name="isDeclared" defaultChecked={v.fullName !== undefined ? !!v.isDeclared : !!d.isDeclared} className="mt-1 size-4 accent-[#0f7b5f]" />
        <span>
          <span className="block font-medium text-ink">Déclaré à la CNSS</span>
          <span className="text-muted">Le salaire ci-dessus est alors le brut : CNSS, AMO et IR sont retirés automatiquement.</span>
        </span>
      </label>
      <Field label="Personnes à charge" error={err.dependents} hint="Conjoint et enfants, pour le calcul de l'IR.">
        <input name="dependents" defaultValue={v.dependents ?? d.dependents ?? "0"} inputMode="numeric" className={num} />
      </Field>
    </>
  );
}

export function AddEmployee({ today }: { today: string }) {
  return (
    <PanelForm label="Ajouter un employé" icon={<UserPlus className="size-4" />} title="Nouvel employé" action={createEmployee} submit="Ajouter">
      {({ err, v }) => <EmployeeFields err={err} v={v} d={{ hireDate: today }} />}
    </PanelForm>
  );
}

export function EditEmployee({ e }: { e: EmployeeValues }) {
  return (
    <PanelForm label="Modifier" icon={<Pencil className="size-3.5" />} variant="ghost" size="sm" title={`Modifier — ${e.fullName}`} action={updateEmployee} submit="Enregistrer" hidden={{ employeeId: e.id }}>
      {({ err, v }) => <EmployeeFields err={err} v={v} d={e} />}
    </PanelForm>
  );
}

export function AddAdvance({ staff, today }: { staff: { id: string; name: string }[]; today: string }) {
  return (
    <PanelForm label="Avance" icon={<HandCoins className="size-4" />} title="Avance sur salaire" description="Elle sera retirée du prochain salaire." action={createAdvance} submit="Enregistrer l'avance">
      {({ err, v }) => (
        <>
          <Field label="Employé" error={err.employeeId}>
            <select key={v.employeeId ?? "e"} name="employeeId" defaultValue={v.employeeId ?? ""} className={inputCls} aria-invalid={!!err.employeeId}>
              <option value="" disabled>Choisir…</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Montant (MAD)" error={err.amount}>
              <input name="amount" defaultValue={v.amount} inputMode="decimal" className={num} aria-invalid={!!err.amount} />
            </Field>
            <Field label="Date" error={err.advanceDate}>
              <input name="advanceDate" type="date" defaultValue={v.advanceDate ?? today} className={inputCls} />
            </Field>
          </div>
          <Field label="Paiement">
            <select name="paymentMethod" defaultValue={v.paymentMethod ?? "CASH"} className={inputCls}>
              <option value="CASH">Espèces</option>
              <option value="TRANSFER">Virement</option>
              <option value="CHEQUE">Chèque</option>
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

export function PayButton({ employeeId, name, month, monthName, daily, days }: { employeeId: string; name: string; month: string; monthName: string; daily: boolean; days: number }) {
  return (
    <PanelForm label="Payer" icon={<Banknote className="size-4" />} variant="primary" size="sm" title={`Payer ${name}`} description={monthName} action={paySalary} submit="Confirmer le paiement" hidden={{ employeeId, month }}>
      {({ err, v }) => (
        <>
          {daily && (
            <Field label="Jours travaillés ce mois" error={err.daysWorked}>
              <input name="daysWorked" defaultValue={v.daysWorked ?? String(days)} inputMode="decimal" className={num} />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prime (MAD)" error={err.bonuses}>
              <input name="bonuses" defaultValue={v.bonuses ?? "0"} inputMode="decimal" className={num} />
            </Field>
            <Field label="Retenue (MAD)" error={err.deductions} hint="Absence, casse…">
              <input name="deductions" defaultValue={v.deductions ?? "0"} inputMode="decimal" className={num} />
            </Field>
          </div>
          <Field label="Paiement">
            <select name="paymentMethod" defaultValue={v.paymentMethod ?? "CASH"} className={inputCls}>
              <option value="CASH">Espèces</option>
              <option value="TRANSFER">Virement</option>
              <option value="CHEQUE">Chèque</option>
            </select>
          </Field>
          <p className="text-[15px] text-muted">Le net est recalculé au moment du paiement : salaire + prime − retenue − CNSS, AMO, IR (si déclaré) − avances en cours.</p>
        </>
      )}
    </PanelForm>
  );
}

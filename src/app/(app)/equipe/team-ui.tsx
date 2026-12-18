"use client";

import { KeyRound, Pencil, UserPlus } from "lucide-react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { PanelForm } from "@/components/ui/panel-form";
import { changeMyPassword, saveUser } from "./actions";

export function UserForm({ u, roles }: { u?: { id: string; name: string; email: string; roleId: string }; roles: { id: string; name: string }[] }) {
  return (
    <PanelForm label={u ? "Modifier" : "Ajouter une personne"} icon={u ? <Pencil className="size-3.5" /> : <UserPlus className="size-4" />}
      variant={u ? "ghost" : "primary"} size={u ? "sm" : "md"} title={u ? `Modifier — ${u.name}` : "Nouveau compte"} action={saveUser} submit="Enregistrer" hidden={u ? { userId: u.id } : undefined}>
      {({ err, v }) => (
        <>
          <Field label="Nom" error={err.name}>
            <input name="name" defaultValue={v.name ?? u?.name} className={inputCls} aria-invalid={!!err.name} autoFocus />
          </Field>
          <Field label="E-mail (sert à se connecter)" error={err.email}>
            <input name="email" type="email" defaultValue={v.email ?? u?.email} className={inputCls} aria-invalid={!!err.email} autoComplete="off" />
          </Field>
          <Field label="Rôle" error={err.roleId}>
            <select key={v.roleId ?? "r"} name="roleId" defaultValue={v.roleId ?? u?.roleId ?? ""} className={inputCls} aria-invalid={!!err.roleId}>
              <option value="" disabled>Choisir…</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label={u ? "Nouveau mot de passe (laisser vide pour ne pas changer)" : "Mot de passe"} error={err.password} hint="Au moins 8 caractères.">
            <input name="password" type="password" className={inputCls} aria-invalid={!!err.password} autoComplete="new-password" />
          </Field>
        </>
      )}
    </PanelForm>
  );
}

export function MyPassword() {
  return (
    <PanelForm label="Changer mon mot de passe" icon={<KeyRound className="size-4" />} title="Changer mon mot de passe" action={changeMyPassword} submit="Changer">
      {() => (
        <Field label="Nouveau mot de passe" hint="Au moins 8 caractères.">
          <input name="password" type="password" className={inputCls} autoComplete="new-password" autoFocus />
        </Field>
      )}
    </PanelForm>
  );
}

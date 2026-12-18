"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/form";
import { inputCls } from "@/components/ui/styles";
import { Button } from "@/components/ui/primitives";
import { choosePassword, login, type LoginState } from "./actions";

export function ChoosePasswordForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(choosePassword, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <p className="text-[14.5px] text-ink-2">Première ouverture du site : choisissez le mot de passe des comptes. Vous vous connecterez ensuite avec <strong>owner@demo.restaurantos.test</strong>.</p>
      <Field label="Mot de passe (8 caractères ou plus)">
        <input name="password" type="password" autoComplete="new-password" className={inputCls} autoFocus />
      </Field>
      <Field label="Le même mot de passe, encore une fois">
        <input name="again" type="password" autoComplete="new-password" className={inputCls} />
      </Field>
      {state && <p role="alert" className="rounded-lg bg-bad-soft px-3.5 py-2.5 text-[14px] text-bad">{state.message}</p>}
      <Button type="submit" variant="primary" className="w-full" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer et entrer"}</Button>
    </form>
  );
}

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field label="E-mail">
        <input name="email" type="email" autoComplete="username" defaultValue={state?.email} className={inputCls} autoFocus />
      </Field>
      <Field label="Mot de passe">
        <input name="password" type="password" autoComplete="current-password" className={inputCls} />
      </Field>
      {state && <p role="alert" className="rounded-lg bg-bad-soft px-3.5 py-2.5 text-[14px] text-bad">{state.message}</p>}
      <Button type="submit" variant="primary" className="w-full" disabled={pending}>{pending ? "Connexion…" : "Se connecter"}</Button>
    </form>
  );
}

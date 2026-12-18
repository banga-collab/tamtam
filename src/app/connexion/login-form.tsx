"use client";

import { useActionState } from "react";
import { Field, inputCls } from "@/components/ui/form";
import { Button } from "@/components/ui/primitives";
import { login, type LoginState } from "./actions";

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

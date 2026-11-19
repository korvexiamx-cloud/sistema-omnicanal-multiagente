"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { approveSignupAction, rejectSignupAction, saveTrialDaysAction } from "@/app/(app)/admin/actions";
import { ActionForm, AutoForm, Field } from "@/components/admin-panel/forms";
import { useActionState } from "react";
import { FormMsg } from "@/components/admin-panel/forms";
import type { ClientResult } from "@/app/(app)/admin/actions";

/** Revisión de solicitudes de alta: aprobar muestra el enlace de activación UNA vez; rechazar pide un motivo opcional. */

export function ApproveSignup({ id, label }: { id: string; label: string }) {
  const [state, run, pending] = useActionState<ClientResult, FormData>(approveSignupAction, null);
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Aprobando…" : label}</Button>
      <FormMsg s={state} />
      {state?.activationUrl && (
        <div className="space-y-1 rounded-md border bg-subtle p-3 text-xs">
          <p className="font-semibold">Enlace de activación (solo se muestra ahora):</p>
          <code className="block break-all">{state.activationUrl}</code>
          <Button type="button" variant="outline" size="sm" onClick={() => void navigator.clipboard?.writeText(state.activationUrl ?? "")}>Copiar enlace</Button>
        </div>
      )}
    </form>
  );
}

export function RejectSignup({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>Rechazar</Button>;
  return (
    <ActionForm action={rejectSignupAction} submit="Confirmar rechazo" danger>
      <input type="hidden" name="id" value={id} />
      <Field label="Motivo (opcional, solo lo ves tú)"><Input name="reason" maxLength={500} /></Field>
    </ActionForm>
  );
}

export function TrialDaysForm({ days }: { days: number }) {
  return (
    <AutoForm action={saveTrialDaysAction} className="space-y-3">
      <Field label="Días de prueba de las cuentas nuevas" hint="Aplica a las cuentas que se activen desde ahora.">
        <Input className="w-32" name="days" type="number" min={1} max={90} defaultValue={days} required />
      </Field>
    </AutoForm>
  );
}

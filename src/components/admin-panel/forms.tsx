"use client";

import { useActionState, useEffect, useRef, useState, type FormHTMLAttributes, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import type { ClientResult } from "@/app/(app)/admin/actions";

/** Piezas comunes de los formularios del panel de administración. */

export type Action = (prev: ClientResult, form: FormData) => Promise<ClientResult>;

export const fieldCls = "flex flex-col gap-1.5 text-sm font-semibold";
export const hintCls = "text-xs font-normal text-text-2";

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn(fieldCls, className)}>
      {label}
      {children}
      {hint && <span className={hintCls}>{hint}</span>}
    </label>
  );
}

export function FormMsg({ s }: { s: ClientResult }) {
  if (!s) return null;
  if (s.error) return <p role="alert" className="text-sm font-medium text-danger-text">{s.error}</p>;
  if (s.ok) return <p role="status" className="text-sm font-medium text-success-text">{s.ok}</p>;
  return null;
}

/** Contraseña recién creada: se muestra una vez para copiarla y mandarla. */
export function CredentialsCard({ creds }: { creds: NonNullable<NonNullable<ClientResult>["credentials"]> }) {
  const text = `Acceso a ${creds.business}\n${creds.url ? `Dirección: ${creds.url}\n` : ""}Usuario: ${creds.user}\nContraseña: ${creds.password}`;
  return (
    <div className="space-y-2 rounded-md border border-border-strong bg-subtle p-4 text-sm">
      <p className="font-semibold">Datos de acceso (cópialos ahora: la contraseña no se vuelve a mostrar)</p>
      <pre className="whitespace-pre-wrap font-mono text-xs">{text}</pre>
      <Button type="button" variant="outline" size="sm" onClick={() => void navigator.clipboard?.writeText(text)}>
        Copiar
      </Button>
    </div>
  );
}

/** Formulario con botón: muestra el resultado de la acción de servidor. */
export function ActionForm({
  action,
  children,
  submit,
  className,
  onDone,
  danger,
  confirm,
}: {
  action: Action;
  children: ReactNode;
  submit: string;
  className?: string;
  onDone?: (r: NonNullable<ClientResult>) => void;
  danger?: boolean;
  /** Si se pasa, pide confirmación dentro del CRM antes de enviar. */
  confirm?: { message: string; title?: string; confirmLabel?: string };
}) {
  const [state, run, pending] = useActionState<ClientResult, FormData>(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);
  useEffect(() => {
    if (state && !state.error) onDone?.(state);
  }, [state, onDone]);
  return (
    <form
      ref={ref}
      action={run}
      className={cn("space-y-3", className)}
      onSubmit={async (e) => {
        if (!confirm || confirmed.current) {
          confirmed.current = false;
          return;
        }
        e.preventDefault();
        if (await confirmDialog(confirm.message, { title: confirm.title, confirmLabel: confirm.confirmLabel ?? submit, danger })) {
          confirmed.current = true;
          ref.current?.requestSubmit();
        }
      }}
    >
      {children}
      <FormMsg s={state} />
      {state?.credentials && <CredentialsCard creds={state.credentials} />}
      <Button type="submit" variant={danger ? "destructive" : "default"} disabled={pending}>
        {pending ? "Guardando…" : submit}
      </Button>
    </form>
  );
}

type Status = { kind: "idle" } | { kind: "saving" } | { kind: "ok"; text: string } | { kind: "error"; text: string } | { kind: "incomplete" };

/** Los controles que se eligen (lista, casilla, fecha) se guardan casi al instante; el texto, al dejar de escribir o salir del campo. */
const isChoice = (el: EventTarget) =>
  el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && ["checkbox", "radio", "date"].includes(el.type));

/**
 * Formulario con AUTOGUARDADO: no hay botón «Guardar». Cada cambio llama a la acción de servidor directamente (sin
 * `<form action>`), así React no reinicia los campos al terminar. `blurOnly` guarda solo al salir del campo o con Enter.
 */
export function AutoForm({
  action,
  blurOnly,
  onSaved,
  children,
  ...props
}: Omit<FormHTMLAttributes<HTMLFormElement>, "action" | "onSubmit" | "onChange" | "onBlur"> & {
  action: Action;
  blurOnly?: boolean;
  onSaved?: (r: NonNullable<ClientResult>) => void;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const seq = useRef(0);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function save() {
    timer.current = null;
    const form = ref.current;
    if (!form || !dirty.current) return;
    if (!form.checkValidity()) {
      setStatus({ kind: "incomplete" });
      return;
    }
    dirty.current = false;
    const id = ++seq.current;
    setStatus({ kind: "saving" });
    let r: ClientResult;
    try {
      r = await action(null, new FormData(form));
    } catch {
      r = { error: "No se pudo guardar. Revisa tu conexión e inténtalo otra vez." };
    }
    if (id !== seq.current) return; // ya hay un guardado más nuevo en camino
    if (r?.error) {
      dirty.current = true; // sigue pendiente: el siguiente cambio o salir del campo lo reintenta
      setStatus({ kind: "error", text: r.error });
      return;
    }
    setStatus({ kind: "ok", text: r?.ok ?? "Guardado" });
    if (r) onSaved?.(r);
  }

  function schedule(ms: number) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, ms);
  }

  return (
    <form
      {...props}
      ref={ref}
      onChange={(e) => {
        dirty.current = true;
        setStatus((s) => (s.kind === "saving" ? s : { kind: "idle" }));
        if (blurOnly) return;
        schedule(isChoice(e.target) ? 250 : 1000);
      }}
      onBlur={() => {
        if (!dirty.current) return;
        if (timer.current) clearTimeout(timer.current);
        void save();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (timer.current) clearTimeout(timer.current);
        void save();
      }}
    >
      {children}
      <div className="min-h-5 text-xs" aria-live="polite">
        {status.kind === "saving" && <span className="text-text-2">Guardando…</span>}
        {status.kind === "ok" && <span role="status" className="font-medium text-success-text">{status.text}</span>}
        {status.kind === "error" && <span role="alert" className="font-medium text-danger-text">{status.text}</span>}
        {status.kind === "incomplete" && <span className="text-text-2">Completa los datos obligatorios para que se guarde.</span>}
        {status.kind === "idle" && <span className="text-text-3">Se guarda solo.</span>}
      </div>
    </form>
  );
}

/** Contraseña aleatoria con minúscula, mayúscula, número y símbolo. */
export function generatePassword(length = 14): string {
  const sets = ["abcdefghijkmnopqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%*-_+?"];
  const all = sets.join("");
  const rand = (max: number) => {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    do crypto.getRandomValues(buf);
    while ((buf[0] ?? 0) >= limit);
    return (buf[0] ?? 0) % max;
  };
  const out = sets.map((s) => s[rand(s.length)] ?? "a");
  while (out.length < length) out.push(all[rand(all.length)] ?? "a");
  for (let i = out.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [out[i], out[j]] = [out[j] ?? "a", out[i] ?? "a"];
  }
  return out.join("");
}

/** Campo de contraseña inicial con botón «Generar». */
export function PasswordField({ name, label }: { name: string; label: string }) {
  const [pw, setPw] = useState("");
  return (
    <div className={fieldCls}>
      <Label htmlFor={`pw-${name}`}>{label}</Label>
      <div className="flex gap-2">
        <Input id={`pw-${name}`} className="font-mono" name={name} value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} maxLength={128} autoComplete="off" />
        <Button type="button" variant="outline" onClick={() => setPw(generatePassword(14))}>Generar</Button>
      </div>
    </div>
  );
}

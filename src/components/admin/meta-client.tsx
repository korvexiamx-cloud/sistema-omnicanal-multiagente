"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { SecretValue } from "@/components/ui/secret-value";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";

type Status = {
  values: {
    appId: string;
    whatsappConfigId: string;
    facebookLoginConfigId: string;
    instagramAppId: string;
  };
  secretsSet: { appSecret: boolean; instagramAppSecret: boolean };
  effective: {
    whatsapp: boolean;
    facebook: boolean;
    instagram: boolean;
    webhookSignature: boolean;
  };
};

type WebhookInfo = {
  url: string;
  instagramUrl: string | null;
  messengerUrl: string | null;
  verifyToken: string;
};

/** `children` va justo debajo de los indicadores de estado (lo verde va hasta arriba) y antes de las tarjetas. */
export function MetaAdminClient({ children }: { children?: React.ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [webhook, setWebhook] = useState<WebhookInfo | null>(null);
  const [form, setForm] = useState({
    appId: "",
    appSecret: "",
    whatsappConfigId: "",
    facebookLoginConfigId: "",
    instagramAppId: "",
    instagramAppSecret: "",
  });
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, w] = await Promise.all([
      fetch("/api/admin/meta").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/webhook").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (s) {
      setStatus(s);
      setForm((f) => ({ ...f, ...s.values, appSecret: "", instagramAppSecret: "" }));
    }
    if (w) setWebhook(w);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Autoguardado: sin botón. Los secretos en blanco se omiten (conservan lo ya guardado); tras guardar se vacían los
  // campos de secreto (nunca se vuelven a mostrar) y solo se vuelve a leer el estado, no el formulario.
  const { status: saveStatus, retry } = useAutosave({
    value: form,
    ready: status !== null,
    delay: 1500,
    save: async (v) => {
      const payload: Record<string, string> = {
        appId: v.appId,
        whatsappConfigId: v.whatsappConfigId,
        facebookLoginConfigId: v.facebookLoginConfigId,
        instagramAppId: v.instagramAppId,
      };
      if (v.appSecret.trim()) payload.appSecret = v.appSecret;
      if (v.instagramAppSecret.trim()) payload.instagramAppSecret = v.instagramAppSecret;
      const res = await fetch("/api/admin/meta", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => null);
      if (!res?.ok) return false;
      // Solo se vacía el secreto que se acaba de guardar (si siguió escribiendo otro valor, se conserva).
      setForm((f) => ({
        ...f,
        appSecret: f.appSecret === v.appSecret ? "" : f.appSecret,
        instagramAppSecret: f.instagramAppSecret === v.instagramAppSecret ? "" : f.instagramAppSecret,
      }));
      void fetch("/api/admin/meta")
        .then((r) => (r.ok ? r.json() : null))
        .then((s) => s && setStatus(s))
        .catch(() => undefined);
      return { value: { ...v, appSecret: "", instagramAppSecret: "" } };
    },
  });

  function copy(text: string, which: string) {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(which);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  if (!status)
    return (
      <div className="space-y-6">
        <p className="text-sm text-muted-foreground">Cargando…</p>
        {children}
      </div>
    );

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <StatusBadge ok={status.effective.whatsapp} label="WhatsApp Embedded Signup" />
        <StatusBadge ok={status.effective.facebook} label="Messenger (Facebook Login)" />
        <StatusBadge ok={status.effective.instagram} label="Instagram Login" />
        <StatusBadge ok={status.effective.webhookSignature} label="Firma del webhook" />
        {/* El estado del guardado automático va aquí, en la misma fila, para no abrir un renglón extra al final. */}
        <span className="ml-auto">
          <SaveIndicator status={saveStatus} onRetry={retry} />
        </span>
      </div>

      {children}

      <CollapsibleCard
        title="App de Meta (WhatsApp y Messenger)"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field id="appId" label="App ID" value={form.appId} onChange={set("appId")} />
          <Field
            id="appSecret"
            label="App Secret"
            value={form.appSecret}
            onChange={set("appSecret")}
            placeholder={
              status.secretsSet.appSecret ? "Guardado — escribe uno nuevo para cambiarlo" : ""
            }
          />
          <Field
            id="whatsappConfigId"
            label="WhatsApp Configuration ID"
            value={form.whatsappConfigId}
            onChange={set("whatsappConfigId")}
          />
          <Field
            id="facebookLoginConfigId"
            label="Facebook Login Configuration ID"
            value={form.facebookLoginConfigId}
            onChange={set("facebookLoginConfigId")}
          />
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        title="Instagram"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            id="igAppId"
            label="Instagram App ID"
            value={form.instagramAppId}
            onChange={set("instagramAppId")}
          />
          <Field
            id="igAppSecret"
            label="Instagram App Secret"
            value={form.instagramAppSecret}
            onChange={set("instagramAppSecret")}
            placeholder={
              status.secretsSet.instagramAppSecret
                ? "Guardado — escribe uno nuevo para cambiarlo"
                : ""
            }
          />
        </div>
      </CollapsibleCard>

      {webhook && (
        <CollapsibleCard
          title="Configura esto en el panel de Meta"
        >
          <div className="space-y-3">
            <p className="text-xs text-warning-text">Trátalas como contraseñas: llevan el token secreto en la ruta.</p>
            <CopyRow label="Webhook de WhatsApp" value={webhook.url} id="wa" copied={copied} onCopy={copy} />
            {webhook.messengerUrl && (
              <CopyRow
                label="Webhook de Messenger"
                value={webhook.messengerUrl}
                id="ms"
                copied={copied}
                onCopy={copy}
              />
            )}
            {webhook.instagramUrl && (
              <CopyRow
                label="Webhook de Instagram"
                value={webhook.instagramUrl}
                id="ig"
                copied={copied}
                onCopy={copy}
              />
            )}
            <CopyRow
              label="Verify token (el mismo para los tres)"
              value={webhook.verifyToken}
              id="vt"
              copied={copied}
              onCopy={copy}
            />
          </div>
        </CollapsibleCard>
      )}
    </div>
  );
}

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <Badge variant={ok ? "success" : "outline"} className="gap-1">
      {ok && <CheckCircle2 className="h-3 w-3" />}
      {label}: {ok ? "listo" : "sin configurar"}
    </Badge>
  );
}

function Field({
  id,
  label,
  hint,
  ...props
}: { id: string; label: string; hint?: string } & Omit<
  React.ComponentProps<typeof PasswordInput>,
  "id" | "revealLabel"
>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {/* Todo lo de esta pantalla va oculto: IDs y secretos de la app de Meta. */}
      <PasswordInput id={id} autoComplete="off" revealLabel={label} {...props} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function CopyRow({
  label,
  value,
  id,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  id: string;
  copied: string | null;
  onCopy: (text: string, which: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <SecretValue value={value} label={label} />
        <Button
          variant="outline"
          size="icon"
          aria-label={`Copiar ${label}`}
          onClick={() => onCopy(value, id)}
        >
          <Copy className="h-4 w-4" />
        </Button>
        {copied === id && <span className="text-xs text-primary">Copiado ✓</span>}
      </div>
    </div>
  );
}

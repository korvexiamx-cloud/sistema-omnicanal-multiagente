"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SecretValue } from "@/components/ui/secret-value";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Connection = {
  status: "connected" | "reconnect_required";
  clientId: string;
  secretLast4: string;
  mode: "sandbox" | "live";
  hasWebhookId: boolean;
  webhookUrl: string;
} | null;

/** Conexión de PayPal: Client ID + Secret (cifrado) + ID del webhook. El secreto no vuelve a mostrarse. */
export function PaypalCard({ onChanged }: { onChanged?: () => void }) {
  const [connection, setConnection] = useState<Connection>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [webhookId, setWebhookId] = useState("");
  const [mode, setMode] = useState<"sandbox" | "live">("live");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/payments/paypal").catch(() => null);
    if (res?.ok) {
      const c = ((await res.json()) as { connection: Connection }).connection;
      setConnection(c);
      if (c) setMode(c.mode);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasCredentials = clientId.trim() && clientSecret.trim();
  const canSave = Boolean(hasCredentials || (connection && (webhookId.trim() || mode !== connection.mode)));

  async function save() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/settings/payments/paypal", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        clientId: clientId.trim() || undefined,
        clientSecret: clientSecret.trim() || undefined,
        webhookId: webhookId.trim() || undefined,
        mode,
      }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      return setError(b?.error?.message ?? "No se pudo guardar");
    }
    setClientId("");
    setClientSecret("");
    setWebhookId("");
    await load();
    onChanged?.();
  }

  async function disconnect() {
    if (!await confirmDialog("¿Desconectar PayPal? Los links ya enviados dejarán de conciliarse solos.")) return;
    await fetch("/api/settings/payments/paypal", { method: "DELETE" }).catch(() => null);
    setConnection(null);
    onChanged?.();
  }

  return (
    <CollapsibleCard
      title="PayPal"
      summary={
        connection
          ? `Conectado · ${connection.mode === "sandbox" ? "modo de pruebas" : "modo real"} · secret ····${connection.secretLast4}`
          : undefined
      }
    >
      {connection?.status === "reconnect_required" && (
        <p className="text-sm text-warning-text">Las credenciales expiraron o fueron revocadas — pega unas nuevas abajo.</p>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        {(["live", "sandbox"] as const).map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name="paypal-mode" checked={mode === m} onChange={() => setMode(m)} />
            {m === "live" ? "Real" : "Pruebas (sandbox)"}
          </label>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pp-client">Client ID</Label>
          <Input
            id="pp-client"
            autoComplete="off"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder={connection ? `Guardado: ${connection.clientId.slice(0, 6)}…` : "Client ID de tu app de PayPal"}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pp-secret">Secret</Label>
          <Input
            id="pp-secret"
            type="password"
            autoComplete="off"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            placeholder={connection ? "Ya guardado — pégalo junto al Client ID para reemplazarlo" : "Secret de tu app de PayPal"}
          />
        </div>
      </div>
      {connection && (
        <div className="space-y-2">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-text-2">
              Registra esta URL en PayPal → tu app → Webhooks, con los eventos <code>CHECKOUT.ORDER.APPROVED</code> y{" "}
              <code>PAYMENT.CAPTURE.COMPLETED</code>:
            </p>
            <SecretValue value={connection.webhookUrl} label="la URL del webhook de PayPal" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pp-webhook">ID del webhook {connection.hasWebhookId ? "(ya guardado)" : ""}</Label>
            <Input
              id="pp-webhook"
              autoComplete="off"
              value={webhookId}
              onChange={(e) => setWebhookId(e.target.value)}
              placeholder="El «Webhook ID» que PayPal te muestra al crearlo"
            />
            <p className="text-xs text-text-3">Sin él se rechaza toda notificación: PayPal firma cada evento y el CRM lo verifica.</p>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || !canSave} onClick={() => void save()}>
          {busy ? "Guardando…" : !connection ? "Conectar PayPal" : hasCredentials ? "Reconectar" : "Guardar cambios"}
        </Button>
        {connection && (
          <Button variant="outline" onClick={() => void disconnect()}>
            Desconectar
          </Button>
        )}
      </div>
    </CollapsibleCard>
  );
}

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
  accessTokenLast4: string;
  sandbox: boolean;
  hasWebhookSecret: boolean;
  webhookUrl: string;
} | null;

/** Conexión de Mercado Pago: access token + clave secreta de las notificaciones. Nada de esto vuelve a mostrarse. */
export function MercadoPagoCard({ onChanged }: { onChanged?: () => void }) {
  const [connection, setConnection] = useState<Connection>(null);
  const [accessToken, setAccessToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/payments/mercadopago").catch(() => null);
    if (res?.ok) setConnection(((await res.json()) as { connection: Connection }).connection);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/settings/payments/mercadopago", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        accessToken: accessToken.trim() || undefined,
        webhookSecret: webhookSecret.trim() || undefined,
      }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      return setError(b?.error?.message ?? "No se pudo guardar");
    }
    setAccessToken("");
    setWebhookSecret("");
    await load();
    onChanged?.();
  }

  async function disconnect() {
    if (!await confirmDialog("¿Desconectar Mercado Pago? Los links ya enviados dejarán de conciliarse solos.")) return;
    await fetch("/api/settings/payments/mercadopago", { method: "DELETE" }).catch(() => null);
    setConnection(null);
    onChanged?.();
  }

  return (
    <CollapsibleCard
      title="Mercado Pago"
      summary={
        connection
          ? `Conectado · token ····${connection.accessTokenLast4}${connection.sandbox ? " · modo de pruebas" : ""}`
          : undefined
      }
    >
      {connection?.status === "reconnect_required" && (
        <p className="text-sm text-warning-text">El access token expiró o fue revocado — pega uno nuevo abajo.</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mp-token">Access token</Label>
          <Input
            id="mp-token"
            type="password"
            autoComplete="off"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder={connection ? "Ya guardado — déjalo vacío para conservarlo" : "APP_USR-… (o TEST-… para pruebas)"}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mp-secret">Clave secreta de las notificaciones</Label>
          <Input
            id="mp-secret"
            type="password"
            autoComplete="off"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder={connection?.hasWebhookSecret ? "Ya guardada" : "Pégala después de registrar la URL"}
          />
          <p className="text-xs text-text-3">Sin ella los pagos no se marcan solos (se rechaza toda notificación sin firma).</p>
        </div>
      </div>
      {connection && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-text-2">
            Pégala en Mercado Pago → Tu aplicación → Webhooks (evento <code>Pagos</code>):
          </p>
          <SecretValue value={connection.webhookUrl} label="la URL del webhook de Mercado Pago" />
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || (!accessToken.trim() && !(connection && webhookSecret.trim()))} onClick={() => void save()}>
          {busy ? "Guardando…" : !connection ? "Conectar Mercado Pago" : accessToken.trim() ? "Reconectar" : "Guardar clave secreta"}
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

"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PaymentHandoffCard } from "@/components/agent/payment-handoff-card";
import { PaymentProviderCard } from "@/components/settings/payment-provider-card";
import { MercadoPagoCard } from "@/components/settings/mercadopago-card";
import { PaypalCard } from "@/components/settings/paypal-card";
import { ConnectedBanner } from "@/components/settings/connected-banner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SecretValue } from "@/components/ui/secret-value";

type Connection = {
  status: "connected" | "reconnect_required";
  secretKeyLast4: string;
  hasWebhookSecret: boolean;
  webhookUrl: string;
  autoSendStageId: string | null;
} | null;

type Stage = { id: string; name: string };

export function PaymentsClient() {
  const [connection, setConnection] = useState<Connection>(null);
  const [stages, setStages] = useState<Stage[]>([]);
  const [secretKey, setSecretKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [autoSendStageId, setAutoSendStageId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showWebhook, setShowWebhook] = useState(false);
  const [providersKey, setProvidersKey] = useState(0);

  const refetch = useCallback(async () => {
    const [connRes, stagesRes] = await Promise.all([
      fetch("/api/settings/payments").catch(() => null),
      fetch("/api/pipeline/stages").catch(() => null),
    ]);
    setLoading(false);
    if (connRes?.ok) {
      const data = (await connRes.json()) as { connection: Connection };
      setConnection(data.connection);
      setAutoSendStageId(data.connection?.autoSendStageId ?? "");
    }
    if (stagesRes?.ok) {
      const data = (await stagesRes.json()) as { stages: Stage[] };
      setStages(data.stages);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function connect() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/settings/payments", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secretKey: secretKey.trim() || undefined,
        webhookSecret: webhookSecret.trim() || undefined,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setError(body?.error?.message ?? "No se pudo conectar Stripe");
      return;
    }
    setSecretKey("");
    setWebhookSecret("");
    await refetch();
  }

  async function saveAutoSend(stageId: string) {
    setAutoSendStageId(stageId);
    await fetch("/api/settings/payments", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autoSendStageId: stageId || null }),
    }).catch(() => null);
  }

  if (loading) return null;

  return (
    <div className="space-y-6">
      {connection && (
        <ConnectedBanner
          status={connection.status}
          title="Stripe conectado"
          detail={<>secret key ····{connection.secretKeyLast4}</>}
          reconnectMessage="La key expiró o fue revocada — reconéctala abajo."
        >
          <button
            type="button"
            onClick={() => setShowWebhook((v) => !v)}
            aria-expanded={showWebhook}
            className="flex items-center gap-1 text-xs font-semibold text-text-2"
          >
            URL del webhook
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showWebhook ? "rotate-180" : ""}`}
            />
          </button>
          {showWebhook && (
            <div className="mt-1 space-y-1">
              <p className="text-xs font-semibold text-text-2">
                Pégala en Stripe → Desarrolladores → Webhooks:
              </p>
              <div className="flex items-center gap-2">
                <SecretValue
                  value={connection.webhookUrl}
                  label="la URL del webhook"
                />
              </div>
              <p className="text-xs text-text-3">
                Evento a suscribir: <code>checkout.session.completed</code>.{" "}
                {connection.hasWebhookSecret
                  ? "Firma configurada."
                  : "Falta pegar el signing secret (whsec_...) de ese endpoint abajo — sin él, los pagos no mueven el lead solos."}
              </p>
            </div>
          )}
        </ConnectedBanner>
      )}

      <CollapsibleCard
        title="Stripe"
        summary={connection ? "Conectado" : undefined}
      >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="stripe-key">Secret key</Label>
              <Input
                id="stripe-key"
                type="password"
                value={secretKey}
                onChange={(e) => setSecretKey(e.target.value)}
                placeholder={
                  connection
                    ? "Ya guardada — déjala vacía para conservarla"
                    : "sk_live_…"
                }
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="stripe-webhook-secret">
                Signing secret del webhook{" "}
                {connection ? "(opcional si ya lo pegaste)" : ""}
              </Label>
              <Input
                id="stripe-webhook-secret"
                type="password"
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder="whsec_…"
                autoComplete="off"
              />
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button
            disabled={
              saving ||
              (!secretKey.trim() && !(connection && webhookSecret.trim()))
            }
            onClick={connect}
          >
            {saving
              ? "Guardando…"
              : !connection
                ? "Conectar Stripe"
                : secretKey.trim()
                  ? "Reconectar"
                  : "Guardar signing secret"}
          </Button>
      </CollapsibleCard>

      <MercadoPagoCard onChanged={() => setProvidersKey((k) => k + 1)} />

      <PaypalCard onChanged={() => setProvidersKey((k) => k + 1)} />

      <PaymentProviderCard reloadKey={providersKey} />

      <PaymentHandoffCard />

      {connection && (
        <CollapsibleCard
          title="Envío automático"
          summary={stages.find((x) => x.id === autoSendStageId)?.name ?? "Apagado"}
        >
          <select
            value={autoSendStageId}
            onChange={(e) => void saveAutoSend(e.target.value)}
            className="h-9 rounded-md border border-border-strong bg-background px-3 text-sm"
          >
            <option value="">Apagado</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </CollapsibleCard>
      )}
    </div>
  );
}

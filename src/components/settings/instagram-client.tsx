"use client";
import { OperatorText } from "@/components/operator-provider";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput } from "@/components/ui/password-input";
import { MaskedText } from "@/components/ui/masked-text";
import { AlertTriangle, CheckCircle2, Instagram } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/**
 * 014 — Conexión del canal de Instagram.
 *
 * Camino principal: "Continuar con Instagram" — el operador es Tech Provider con
 * su propia app de Meta ya aprobada; el negocio solo autoriza, sin tocar
 * developers.facebook.com. El login de Instagram autoriza exactamente la
 * cuenta con la que se entra, así que no hay selector como en Messenger.
 *
 * Camino manual (BYO app): se mantiene para el negocio que ya trae su propia
 * app y prefiere pegar el token directamente.
 */

type Connection = {
  igUserId: string | null;
  username: string | null;
  status: "connected" | "reconnect_required";
  tokenLast4: string;
};

type WebhookInfo = {
  instagramUrl: string | null;
  verifyToken: string;
  isHttps: boolean;
  signatureLayer: boolean;
  instagramOAuthAvailable: boolean;
};

/**
 * `tech` = SOLO la conexión manual con app propia (se ve en Administración → App de Meta, súper-admin). Sin él es la
 * pantalla del cliente: estado, «Continuar con Instagram», reconectar. El webhook vive en App de Meta, no aquí.
 */
export function InstagramClient({ tech = false }: { tech?: boolean }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [webhook, setWebhook] = useState<WebhookInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [igUserId, setIgUserId] = useState("");
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [resubbing, setResubbing] = useState(false);

  const refetch = useCallback(async () => {
    const [c, w] = await Promise.all([
      fetch("/api/settings/instagram").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/webhook").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (c) {
      setConnection(c.connection);
      if (c.connection?.igUserId) setIgUserId(c.connection.igUserId);
    }
    if (w) setWebhook(w);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  // Estado que vuelve en la URL tras el login con Instagram (connected/error).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected")) {
      setSaved("Cuenta conectada");
      void refetch();
    } else if (params.get("error")) {
      setError(decodeURIComponent(params.get("error")!));
    }
    if (params.toString()) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar, lee la URL una vez.
  }, []);

  async function saveManual() {
    setSaving(true);
    setError(null);
    setSaved(null);
    const res = await fetch("/api/settings/instagram", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        igUserId: igUserId.trim(),
        token: token.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo conectar la cuenta");
      return;
    }
    const data = (await res.json()) as { username?: string | null };
    setToken("");
    setSaved(data.username ? `Cuenta conectada: @${data.username}` : "Conexión guardada");
    void refetch();
  }

  async function resubscribe() {
    setResubbing(true);
    setError(null);
    const res = await fetch("/api/settings/instagram/resubscribe", { method: "POST" }).catch(
      () => null
    );
    setResubbing(false);
    if (res?.ok) setSaved("Suscripción actualizada: ya llegan tus DM y comentarios");
    else {
      const b = await res?.json().catch(() => null);
      setError(b?.error?.message ?? "No se pudo actualizar la suscripción");
    }
  }

  async function disconnect() {
    if (!await confirmDialog("¿Desconectar Instagram? Podrás conectar otra cuenta después.")) return;
    setDisconnecting(true);
    setError(null);
    setSaved(null);
    const res = await fetch("/api/settings/instagram", { method: "DELETE" }).catch(() => null);
    setDisconnecting(false);
    if (!res?.ok) {
      setError("No se pudo desconectar la cuenta");
      return;
    }
    setIgUserId("");
    setToken("");
    setSaved("Cuenta desconectada");
    void refetch();
  }

  if (!loaded) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  return (
    <div className="space-y-6">
      {!tech && connection?.status === "reconnect_required" && (
        <div className="flex items-start gap-2 rounded-lg border border-danger-soft bg-danger-tint p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium text-danger-text">El token expiró o fue revocado.</p>
            <p className="text-danger-text opacity-80">
              Los envíos por Instagram están pausados. Reconecta abajo.
            </p>
          </div>
        </div>
      )}

      {!tech && connection?.status === "connected" && (
        <div className="flex items-center gap-3 rounded-lg border border-success-soft bg-success-tint p-4">
          <CheckCircle2 className="h-5 w-5 text-success" />
          <div className="flex-1 text-sm">
            <p className="font-medium text-success-text">
              Conectado{connection.username ? `: @${connection.username}` : ""}
            </p>
            <p className="text-success-text opacity-80">
              igUserId <MaskedText value={connection.igUserId ?? ""} label="el igUserId" /> · token que
              termina en ····{connection.tokenLast4}
            </p>
          </div>
          <Badge variant="success">Instagram activo</Badge>
          <Button size="sm" variant="outline" disabled={resubbing} onClick={() => void resubscribe()}>
            Actualizar suscripción
          </Button>
          <Button size="sm" variant="outline" disabled={disconnecting} onClick={() => void disconnect()}>
            Desconectar
          </Button>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
      {saved && <p className="text-sm text-success-text">{saved} ✓</p>}

      {!tech && webhook?.instagramOAuthAvailable && (
        <Card>
          <CardHeader>
            <CardTitle>{connection ? "Reconectar Instagram" : "Conectar Instagram"}</CardTitle>
            <CardDescription>
              Los DM que le escriben a tu cuenta entran a la misma bandeja que WhatsApp, con su
              distintivo de canal.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              className="bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white hover:opacity-90"
              onClick={() => (window.location.href = "/api/oauth/instagram/start")}
            >
              <Instagram className="h-4 w-4" /> Continuar con Instagram
            </Button>
          </CardContent>
        </Card>
      )}

      {!tech && webhook && !webhook.instagramOAuthAvailable && !connection && (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">
          <OperatorText text="La conexión de Instagram la activa {operadorCorto} por ti: escríbenos y dejamos tu cuenta lista." />
        </p>
      )}

      {tech && (
      <CollapsibleCard
        defaultOpen
        title="Conectar con app propia"
        description="Si ya tienes tu propia app de Meta con el producto Instagram, pega aquí el ID de usuario y el token en vez de usar el login."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ig-user-id">ID de usuario de Instagram (user_id)</Label>
            <PasswordInput
              id="ig-user-id"
              value={igUserId}
              onChange={(e) => setIgUserId(e.target.value)}
              placeholder="1784..."
              autoComplete="off"
              revealLabel="el ID de usuario de Instagram"
            />
            <p className="text-xs text-muted-foreground">
              El App-Scoped ID (empieza con 1784…), NO el Instagram-Scoped ID que devuelve
              /me?fields=id — Meta expone los dos y solo el primero coincide con lo que llega
              por el webhook.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ig-token">Token de acceso</Label>
            <Input
              id="ig-token"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="EAAG…"
              autoComplete="off"
            />
          </div>
        </div>
        <Button
          variant="outline"
          disabled={saving || !igUserId.trim() || !token.trim()}
          onClick={() => void saveManual()}
        >
          {saving ? "Probando…" : "Probar y guardar"}
        </Button>
      </CollapsibleCard>
      )}

    </div>
  );
}

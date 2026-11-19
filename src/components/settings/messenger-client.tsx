"use client";
import { OperatorText } from "@/components/operator-provider";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput } from "@/components/ui/password-input";
import { MaskedText } from "@/components/ui/masked-text";
import { AlertTriangle, CheckCircle2, Facebook } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/**
 * 017 — Conexión del canal de Messenger.
 *
 * Camino principal: "Continuar con Facebook" — el operador es Tech Provider con
 * su propia app de Meta ya aprobada; el negocio solo autoriza y elige su
 * página, sin tocar developers.facebook.com. Con varias páginas, se elige
 * aquí — el token de la elegida nunca sale del servidor (`/pending` solo
 * entrega id+nombre).
 *
 * Camino manual (BYO app): se mantiene para el negocio que ya trae su propia
 * app de Meta y prefiere pegar el token de su página directamente.
 */

type Connection = {
  pageId: string | null;
  pageName: string | null;
  status: "connected" | "reconnect_required";
  tokenLast4: string;
};

type WebhookInfo = {
  messengerUrl: string | null;
  verifyToken: string;
  isHttps: boolean;
  signatureLayer: boolean;
  facebookOAuthAvailable: boolean;
};

type PendingPage = { id: string; name: string };

/**
 * `tech` = SOLO la conexión manual con app propia (se ve en Administración → App de Meta, súper-admin). Sin él es la
 * pantalla del cliente: estado, «Continuar con Facebook», reconectar. El webhook vive en App de Meta, no aquí.
 */
export function MessengerClient({ tech = false }: { tech?: boolean }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [webhook, setWebhook] = useState<WebhookInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pageId, setPageId] = useState("");
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pendingPages, setPendingPages] = useState<PendingPage[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [resubbing, setResubbing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const refetch = useCallback(async () => {
    const [c, w] = await Promise.all([
      fetch("/api/settings/messenger").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/webhook").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (c) {
      setConnection(c.connection);
      if (c.connection?.pageId) setPageId(c.connection.pageId);
    }
    if (w) setWebhook(w);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  // Estado que vuelve en la URL tras el login con Facebook (connected/error/pick).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected")) {
      setSaved("Página conectada");
      void refetch();
    } else if (params.get("error")) {
      setError(decodeURIComponent(params.get("error")!));
    } else if (params.get("pick")) {
      fetch("/api/oauth/facebook/pending")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => setPendingPages(data?.pages ?? []))
        .catch(() => setError("No se pudo cargar la lista de páginas"));
    }
    if (params.toString()) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar, lee la URL una vez.
  }, []);

  async function choosePage(id: string) {
    setPicking(true);
    setError(null);
    const res = await fetch("/api/oauth/facebook/select-page", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pageId: id }),
    }).catch(() => null);
    setPicking(false);
    if (!res?.ok) {
      setError("No se pudo conectar esa página; intenta de nuevo");
      return;
    }
    const data = (await res.json()) as { pageName?: string };
    setPendingPages(null);
    setSaved(data.pageName ? `Página conectada: ${data.pageName}` : "Página conectada");
    void refetch();
  }

  async function saveManual() {
    setSaving(true);
    setError(null);
    setSaved(null);
    const res = await fetch("/api/settings/messenger", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pageId: pageId.trim(), token: token.trim() }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo conectar la página");
      return;
    }
    const data = (await res.json()) as { pageName?: string | null };
    setToken("");
    setSaved(data.pageName ? `Página conectada: ${data.pageName}` : "Conexión guardada");
    void refetch();
  }

  async function resubscribe() {
    setResubbing(true);
    setError(null);
    const res = await fetch("/api/settings/messenger/resubscribe", { method: "POST" }).catch(() => null);
    setResubbing(false);
    if (res?.ok) setSaved("Suscripción actualizada: ya llegan tus respuestas desde Meta Business Suite");
    else {
      const b = await res?.json().catch(() => null);
      setError(b?.error?.message ?? "No se pudo actualizar la suscripción");
    }
  }

  async function disconnect() {
    if (!await confirmDialog("¿Desconectar Facebook? Podrás conectar otra página después.")) return;
    setDisconnecting(true);
    setError(null);
    setSaved(null);
    const res = await fetch("/api/settings/messenger", { method: "DELETE" }).catch(() => null);
    setDisconnecting(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo desconectar la página");
      return;
    }
    setPageId("");
    setToken("");
    setSaved("Página desconectada");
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
              Los envíos por Facebook están pausados. Reconecta abajo.
            </p>
          </div>
        </div>
      )}

      {!tech && connection?.status === "connected" && (
        <div className="flex items-center gap-3 rounded-lg border border-success-soft bg-success-tint p-4">
          <CheckCircle2 className="h-5 w-5 text-success" />
          <div className="flex-1 text-sm">
            <p className="font-medium text-success-text">
              Conectado{connection.pageName ? `: ${connection.pageName}` : ""}
            </p>
            <p className="text-success-text opacity-80">
              Página <MaskedText value={connection.pageId ?? ""} label="el ID de la página" /> · token que
              termina en ····{connection.tokenLast4}
            </p>
          </div>
          <Badge variant="success">Facebook activo</Badge>
          <Button size="sm" variant="outline" disabled={resubbing} onClick={() => void resubscribe()}>
            Actualizar suscripción
          </Button>
          <Button size="sm" variant="outline" disabled={disconnecting} onClick={() => void disconnect()}>
            Desconectar
          </Button>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
      {saved && !pendingPages && <p className="text-sm text-success-text">{saved} ✓</p>}

      {!tech && pendingPages && (
        <Card>
          <CardHeader>
            <CardTitle>Elige tu página</CardTitle>
            <CardDescription>
              Tu cuenta administra varias páginas de Facebook — elige con cuál conectar Facebook.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {pendingPages.map((p) => (
              <Button
                key={p.id}
                variant="outline"
                className="w-full justify-start"
                disabled={picking}
                onClick={() => void choosePage(p.id)}
              >
                {p.name}
              </Button>
            ))}
            {pendingPages.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No encontramos páginas para elegir; la sesión pudo expirar.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {!tech && !pendingPages && webhook?.facebookOAuthAvailable && (
        <Card>
          <CardHeader>
            <CardTitle>{connection ? "Reconectar Facebook" : "Conectar Facebook"}</CardTitle>
            <CardDescription>
              Los mensajes que la gente le escribe a tu página entran a la misma bandeja que
              WhatsApp, con su distintivo de canal.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              className="bg-[#1877F2] text-white hover:bg-[#1877F2]/90"
              onClick={() => (window.location.href = "/api/oauth/facebook/start")}
            >
              <Facebook className="h-4 w-4" /> Continuar con Facebook
            </Button>
          </CardContent>
        </Card>
      )}

      {!tech && !pendingPages && webhook && !webhook.facebookOAuthAvailable && !connection && (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">
          <OperatorText text="La conexión de Messenger la activa {operadorCorto} por ti: escríbenos y dejamos tu página lista." />
        </p>
      )}

      {tech && (
        <CollapsibleCard
          defaultOpen
          title="Conectar con app propia"
          description="Si ya tienes tu propia app de Meta con el producto Messenger, pega aquí el ID de la página y su token en vez de usar el login."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fb-page-id">ID de la página</Label>
              <PasswordInput
                id="fb-page-id"
                value={pageId}
                onChange={(e) => setPageId(e.target.value)}
                placeholder="1234567890"
                autoComplete="off"
                revealLabel="el ID de la página"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fb-token">Token de la página</Label>
              <Input
                id="fb-token"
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
            disabled={saving || !pageId.trim() || !token.trim()}
            onClick={() => void saveManual()}
          >
            {saving ? "Probando…" : "Probar y guardar"}
          </Button>
        </CollapsibleCard>
      )}

    </div>
  );
}

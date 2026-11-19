"use client";
import { OperatorText } from "@/components/operator-provider";

import { useCallback, useEffect, useState } from "react";
import { MaskedText } from "@/components/ui/masked-text";
import { PasswordInput } from "@/components/ui/password-input";
import { ConnectedBanner } from "@/components/settings/connected-banner";
import { WhatsappUsageCard } from "@/components/settings/whatsapp-usage-card";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type BusinessVerificationStatus =
  | "verified"
  | "pending"
  | "not_verified"
  | "rejected"
  | "expired"
  | "unknown";

type Connection = {
  wabaId: string;
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  status: "connected" | "reconnect_required";
  tokenLast4: string;
  businessVerificationStatus?: BusinessVerificationStatus;
};

const BUSINESS_VERIFICATION_LABEL: Record<
  BusinessVerificationStatus,
  { text: string; variant: "success" | "destructive" | "warning" | "outline" }
> = {
  verified: { text: "Negocio verificado ✓", variant: "success" },
  pending: { text: "Verificación de negocio en proceso", variant: "warning" },
  not_verified: { text: "Negocio no verificado", variant: "destructive" },
  rejected: { text: "Verificación de negocio rechazada", variant: "destructive" },
  expired: { text: "Verificación de negocio vencida", variant: "destructive" },
  unknown: { text: "No se pudo consultar la verificación", variant: "outline" },
};

/**
 * `tech` = SOLO pegar WABA ID y token a mano (reconectar / actualizar el número), que se ve en Administración →
 * App de Meta (súper-admin). Sin él es la pantalla del cliente: estado y conexión con Meta. El webhook vive en App de Meta.
 */
export function WhatsappWizard({ tech = false }: { tech?: boolean }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [resubbing, setResubbing] = useState(false);
  const [resubMsg, setResubMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function resubscribe() {
    setResubbing(true);
    setResubMsg(null);
    const res = await fetch("/api/settings/whatsapp/resubscribe", { method: "POST" }).catch(() => null);
    setResubbing(false);
    if (res?.ok) {
      setResubMsg({ ok: true, text: "Suscripción actualizada ✓" });
    } else {
      const b = await res?.json().catch(() => null);
      setResubMsg({ ok: false, text: b?.error?.message ?? "No se pudo actualizar la suscripción" });
    }
  }

  const refetch = useCallback(async () => {
    const c = await fetch("/api/settings/whatsapp")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (c) setConnection(c.connection);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  if (!loaded) {
    return <p className="text-sm text-muted-foreground">Cargando…</p>;
  }

  if (tech) return <ConnectForm existing={connection} onSaved={() => void refetch()} />;

  return (
    <div className="space-y-6">
      {connection?.status === "reconnect_required" && (
        <div className="flex items-start gap-2 rounded-lg border border-danger-soft bg-danger-tint p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium text-danger-text">
              El token de WhatsApp expiró o fue revocado.
            </p>
            <p className="text-danger-text opacity-80">
              Los envíos están pausados. Vuelve a conectar tu WhatsApp con Meta aquí abajo para reanudarlos.
            </p>
          </div>
        </div>
      )}

      {connection && connection.status === "connected" && (
        <ConnectedBanner
          title={
            <>
              Número conectado:{" "}
              <MaskedText
                value={connection.displayPhoneNumber ?? connection.phoneNumberId}
                label="el número conectado"
              />
            </>
          }
          detail={
            <>
              {connection.verifiedName ? `${connection.verifiedName} · ` : ""}
              token …{connection.tokenLast4}
            </>
          }
          action={
            <Button size="sm" variant="outline" disabled={resubbing} onClick={() => void resubscribe()}>
              Actualizar suscripción
            </Button>
          }
        >
          {connection.businessVerificationStatus && (
            <Badge variant={BUSINESS_VERIFICATION_LABEL[connection.businessVerificationStatus].variant}>
              {BUSINESS_VERIFICATION_LABEL[connection.businessVerificationStatus].text}
            </Badge>
          )}
          <WhatsappUsageCard />
          {resubMsg && (
            <p className={resubMsg.ok ? "text-xs text-success-text" : "text-xs text-destructive"}>
              {resubMsg.text}
            </p>
          )}
        </ConnectedBanner>
      )}

      <EmbeddedSignupCard onSaved={() => void refetch()} showUnavailable />
    </div>
  );
}

type EmbeddedConfig =
  | { available: false }
  | { available: true; appId: string; configId: string; apiVersion: string };

type FbSdk = {
  init: (opts: Record<string, unknown>) => void;
  login: (
    cb: (res: { authResponse?: { code?: string } | null }) => void,
    opts: Record<string, unknown>
  ) => void;
};

declare global {
  interface Window {
    FB?: FbSdk;
  }
}

function loadFbSdk(appId: string, version: string): Promise<FbSdk> {
  return new Promise((resolve, reject) => {
    const ready = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB!);
    };
    if (window.FB) return ready();
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/es_LA/sdk.js";
    s.async = true;
    s.onload = ready;
    s.onerror = () => reject(new Error("No se pudo cargar el SDK de Facebook"));
    document.body.appendChild(s);
  });
}

/** Botón "Conectar con Meta" (Embedded Signup); solo aparece si la instancia lo tiene configurado. */
function EmbeddedSignupCard({
  onSaved,
  showUnavailable = false,
}: {
  onSaved: () => void;
  /** Para un cliente: avisar que la conexión aún no está lista en vez de dejar la pantalla vacía. */
  showUnavailable?: boolean;
}) {
  const [cfg, setCfg] = useState<EmbeddedConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/settings/whatsapp/embedded")
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then(setCfg)
      .catch(() => setCfg({ available: false }));
  }, []);

  if (!cfg) return null;
  if (!cfg.available) {
    if (!showUnavailable) return null;
    return (
      <Card>
        <CardHeader>
          <CardTitle>Conectar con Meta</CardTitle>
          <CardDescription>
            <OperatorText text="La conexión con Meta todavía no está habilitada en esta cuenta. Escríbele a tu asesor de {operador} para que la active." />
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  async function connect(c: Extract<EmbeddedConfig, { available: true }>) {
    setBusy(true);
    setError(null);
    try {
      const fb = await loadFbSdk(c.appId, c.apiVersion);
      let signup: { wabaId?: string; phoneNumberId?: string } | null = null;

      const onMessage = (ev: MessageEvent) => {
        if (!ev.origin.endsWith("facebook.com")) return;
        try {
          const data = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
          if (data?.type === "WA_EMBEDDED_SIGNUP" && data.event === "FINISH") {
            signup = {
              wabaId: data.data?.waba_id,
              phoneNumberId: data.data?.phone_number_id,
            };
          }
        } catch {
          /* mensaje ajeno */
        }
      };
      window.addEventListener("message", onMessage);

      fb.login(
        (res) => {
          void (async () => {
            const code = res.authResponse?.code;
            // En modo coexistencia, Meta avisa en el propio celular que la
            // sincronización "puede tardar hasta 45 segundos": el evento FINISH
            // (con waba_id/phone_number_id) llega recién cuando eso termina, no
            // al instante del callback de fb.login. Se espera hasta 60s con
            // margen antes de declarar que no se completó.
            for (let i = 0; i < 400 && !signup; i++) {
              await new Promise((r) => setTimeout(r, 150));
            }
            window.removeEventListener("message", onMessage);
            const done = signup as { wabaId?: string; phoneNumberId?: string } | null;
            if (!code) {
              setError("El registro se canceló o no se completó.");
              setBusy(false);
              return;
            }
            // Si Meta no mandó el postMessage FINISH (p. ej. el número ya
            // estaba vinculado a esta app desde un intento anterior de
            // coexistencia, y no hay nada nuevo que autorizar), el backend
            // auto-descubre el WABA/número con el token del code.
            const r = await fetch("/api/settings/whatsapp/embedded", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                code,
                ...(done?.wabaId && done?.phoneNumberId
                  ? { wabaId: done.wabaId, phoneNumberId: done.phoneNumberId }
                  : {}),
              }),
            }).catch(() => null);
            if (!r?.ok) {
              const d = (await r?.json().catch(() => null)) as {
                error?: { message?: string };
              } | null;
              setError(d?.error?.message ?? "No se pudo guardar la conexión");
            } else {
              onSaved();
            }
            setBusy(false);
          })();
        },
        {
          config_id: c.configId,
          response_type: "code",
          override_default_response_type: true,
          // Coexistencia: el negocio sigue usando la app de WhatsApp Business en el
          // mismo número, junto con el agente.
          extras: {
            setup: {},
            featureType: "whatsapp_business_app_onboarding",
            sessionInfoVersion: "3",
          },
        }
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al conectar con Meta");
      setBusy(false);
    }
  }

  return (
    <CollapsibleCard title="Conectar WhatsApp Coexistencial">
        <Button disabled={busy} onClick={() => void connect(cfg)}>
          {busy ? "Conectando…" : "Conectar WhatsApp con Meta"}
        </Button>
        {busy && (
          <p className="text-xs text-muted-foreground">
            Puede tardar hasta un minuto mientras Meta sincroniza tu WhatsApp Business. No cierres esta pestaña.
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
    </CollapsibleCard>
  );
}

function ConnectForm({
  existing,
  onSaved,
}: {
  existing: Connection | null;
  onSaved: () => void;
}) {
  const [wabaId, setWabaId] = useState(existing?.wabaId ?? "");
  const [phoneNumberId, setPhoneNumberId] = useState(
    existing?.phoneNumberId ?? ""
  );
  const [token, setToken] = useState("");
  const [testResult, setTestResult] = useState<
    | { ok: true; display: string }
    | { ok: false; message: string }
    | null
  >(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const canTest = wabaId.trim() && phoneNumberId.trim() && token.trim();

  async function test() {
    setTesting(true);
    setTestResult(null);
    const res = await fetch("/api/settings/whatsapp/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phoneNumberId, token }),
    }).catch(() => null);
    setTesting(false);
    if (!res) {
      setTestResult({ ok: false, message: "Sin conexión con el servidor" });
      return;
    }
    const data = (await res.json().catch(() => null)) as {
      displayPhoneNumber?: string;
      error?: { message?: string };
    } | null;
    if (res.ok && data?.displayPhoneNumber) {
      setTestResult({ ok: true, display: data.displayPhoneNumber });
    } else {
      setTestResult({
        ok: false,
        message: data?.error?.message ?? "La validación falló",
      });
    }
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    const res = await fetch("/api/settings/whatsapp", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wabaId, phoneNumberId, token }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setSaveError(data?.error?.message ?? "No se pudo guardar la conexión");
      return;
    }
    setToken("");
    setTestResult(null);
    onSaved();
  }

  return (
    <CollapsibleCard title={existing ? "Reconectar / actualizar el número" : "Conectar tu número de WhatsApp"}>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="waba-id">WABA ID</Label>
            <PasswordInput
              id="waba-id"
              placeholder="ID de la cuenta de WhatsApp Business"
              value={wabaId}
              onChange={(e) => setWabaId(e.target.value)}
              autoComplete="off"
              revealLabel="el WABA ID"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone-number-id">Phone Number ID</Label>
            <PasswordInput
              id="phone-number-id"
              placeholder="ID del número de teléfono"
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
              autoComplete="off"
              revealLabel="el Phone Number ID"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="token">Token de acceso</Label>
          <Input
            id="token"
            type="password"
            placeholder={existing ? `Guardado (…${existing.tokenLast4}) — pega uno nuevo para cambiarlo` : "EAAG…"}
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setTestResult(null);
            }}
          />
        </div>

        {testResult && (
          <p
            className={`text-sm ${testResult.ok ? "text-success" : "text-destructive"}`}
          >
            {testResult.ok
              ? `✓ Token válido para ${testResult.display}. Ya puedes guardar.`
              : testResult.message}
          </p>
        )}
        {saveError && <p className="text-sm text-destructive">{saveError}</p>}

        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={!canTest || testing}
            onClick={() => void test()}
          >
            {testing ? "Probando…" : "Probar conexión"}
          </Button>
          <Button
            disabled={!testResult?.ok || saving}
            onClick={() => void save()}
          >
            {saving ? "Guardando…" : "Guardar conexión"}
          </Button>
        </div>
    </CollapsibleCard>
  );
}


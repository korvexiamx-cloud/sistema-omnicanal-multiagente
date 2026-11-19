"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { ConnectedBanner } from "@/components/settings/connected-banner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

type Connection = {
  status: "connected" | "reconnect_required";
  address: string;
  displayName: string | null;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  username: string;
  lastError: string | null;
  lastPolledAt: string | null;
} | null;

type Servers = {
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
};

/** Servidores de los proveedores comunes: el resto se escribe a mano. */
const PRESETS: Record<"gmail" | "outlook" | "custom", Servers> = {
  gmail: { imapHost: "imap.gmail.com", imapPort: 993, imapSecure: true, smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecure: true },
  outlook: { imapHost: "outlook.office365.com", imapPort: 993, imapSecure: true, smtpHost: "smtp.office365.com", smtpPort: 587, smtpSecure: false },
  custom: { imapHost: "", imapPort: 993, imapSecure: true, smtpHost: "", smtpPort: 465, smtpSecure: true },
};
type PresetKey = keyof typeof PRESETS;

export function EmailClient() {
  const [connection, setConnection] = useState<Connection>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<PresetKey>("gmail");
  const [address, setAddress] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [servers, setServers] = useState<Servers>(PRESETS.gmail);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/email").catch(() => null);
    setLoading(false);
    if (!res?.ok) return;
    const data = (await res.json()) as { connection: Connection };
    setConnection(data.connection);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  function choosePreset(key: PresetKey) {
    setPreset(key);
    setServers(PRESETS[key]);
  }

  async function connect() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/settings/email", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        address,
        displayName: displayName || undefined,
        username: username || address,
        password,
        ...servers,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setError(body?.error?.message ?? "No se pudo conectar el correo");
      return;
    }
    setPassword("");
    await refetch();
  }

  async function disconnect() {
    setSaving(true);
    await fetch("/api/settings/email", { method: "DELETE" }).catch(() => null);
    setSaving(false);
    await refetch();
  }

  if (loading) return null;

  const ready = address.trim() && password && servers.imapHost && servers.smtpHost;

  return (
    <div className="space-y-6">
      {connection && (
        <ConnectedBanner
          status={connection.status}
          title={<>Correo conectado: {connection.address}</>}
          detail={
            connection.lastError ? (
              <>Último aviso: {connection.lastError}</>
            ) : connection.lastPolledAt ? (
              <>revisado {new Date(connection.lastPolledAt).toLocaleTimeString("es-MX")}</>
            ) : (
              <>esperando la primera revisión</>
            )
          }
          reconnectMessage="La casilla rechazó la contraseña — reconéctala abajo."
          action={
            <Button variant="outline" size="sm" disabled={saving} onClick={disconnect}>
              Desconectar
            </Button>
          }
        />
      )}
      <CollapsibleCard
        title={connection ? "Reconectar correo" : "Conectar correo"}
        defaultOpen={false}
        description={
          <>
            Los correos que lleguen a esta casilla aparecen en la Bandeja y se responden desde ahí, dentro del mismo hilo.
            Solo se importan los correos nuevos (no el historial) y por ahora solo texto, sin adjuntos. En Gmail y Outlook usa una{" "}
            <b>contraseña de aplicación</b>, no tu contraseña normal.
          </>
        }
      >
          <div className="space-y-1.5">
            <Label htmlFor="mail-preset">Proveedor</Label>
            <Select id="mail-preset" value={preset} onChange={(e) => choosePreset(e.target.value as PresetKey)}>
              <option value="gmail">Gmail</option>
              <option value="outlook">Outlook / Microsoft 365</option>
              <option value="custom">Otro (IMAP/SMTP)</option>
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="mail-address">Correo</Label>
              <Input id="mail-address" type="email" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="ventas@tuempresa.com" autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mail-name">Nombre que verá el cliente (opcional)</Label>
              <Input id="mail-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Tu Empresa" autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mail-user">Usuario (si es distinto del correo)</Label>
              <Input id="mail-user" value={username} onChange={(e) => setUsername(e.target.value)} placeholder={address || "igual que el correo"} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mail-pass">Contraseña de aplicación</Label>
              <Input id="mail-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </div>
          </div>
          {preset === "custom" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="imap-host">Servidor IMAP (entrada)</Label>
                <div className="flex gap-2">
                  <Input id="imap-host" value={servers.imapHost} onChange={(e) => setServers({ ...servers, imapHost: e.target.value })} placeholder="imap.tuempresa.com" />
                  <Input aria-label="Puerto IMAP" className="w-24" type="number" value={servers.imapPort} onChange={(e) => setServers({ ...servers, imapPort: Number(e.target.value) })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="smtp-host">Servidor SMTP (salida)</Label>
                <div className="flex gap-2">
                  <Input id="smtp-host" value={servers.smtpHost} onChange={(e) => setServers({ ...servers, smtpHost: e.target.value })} placeholder="smtp.tuempresa.com" />
                  <Input
                    aria-label="Puerto SMTP"
                    className="w-24"
                    type="number"
                    value={servers.smtpPort}
                    onChange={(e) => setServers({ ...servers, smtpPort: Number(e.target.value), smtpSecure: Number(e.target.value) === 465 })}
                  />
                </div>
              </div>
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button disabled={saving || !ready} onClick={connect}>
            <Mail className="h-4 w-4" />
            {saving ? "Probando conexión…" : connection ? "Reconectar correo" : "Conectar correo"}
          </Button>
      </CollapsibleCard>
    </div>
  );
}

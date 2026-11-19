"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/**
 * 2FA opcional (TOTP): cada usuario lo activa/desactiva para SU cuenta desde
 * aquí — nadie más lo puede activar por él (el plugin exige su contraseña).
 * El secreto nunca queda en texto en la UI más allá de esta pantalla, y el
 * paso de verificación es obligatorio: sin confirmar un código real de la
 * app, `twoFactorEnabled` no se enciende (evita que alguien quede bloqueado
 * por no haber guardado bien el QR).
 */
/** Charset de un generador de contraseñas: sin caracteres ambiguos (0/O, 1/l/I). */
const PASSWORD_GENERATOR_CHARSET =
  "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!@#$%^&*-_+=";

/**
 * Genera una contraseña aleatoria con `crypto.getRandomValues` (no
 * `Math.random`, que no es criptográficamente seguro y no debería usarse
 * para nada que proteja una cuenta).
 */
function generateSecurePassword(length = 16): string {
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, (v) => PASSWORD_GENERATOR_CHARSET[v % PASSWORD_GENERATOR_CHARSET.length]).join("");
}

type PasswordStrength = {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClassName: string;
};

/**
 * Heurística simple de fuerza (longitud + variedad de tipos de carácter) —
 * no hace falta una librería para esto, y así no sale de la lista de
 * dependencias de la Constitución (II).
 */
function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: "", barClassName: "bg-transparent" };

  let points = 0;
  if (password.length >= 8) points++;
  if (password.length >= 12) points++;
  if (password.length >= 16) points++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points++;
  if (/\d/.test(password)) points++;
  if (/[^A-Za-z0-9]/.test(password)) points++;

  if (points <= 1) return { score: 0, label: "Muy débil", barClassName: "bg-destructive" };
  if (points === 2) return { score: 1, label: "Débil", barClassName: "bg-destructive" };
  if (points === 3) return { score: 2, label: "Media", barClassName: "bg-amber-500" };
  if (points === 4 || points === 5) return { score: 3, label: "Fuerte", barClassName: "bg-success" };
  return { score: 4, label: "Muy fuerte", barClassName: "bg-success" };
}

function PasswordStrengthMeter({ password }: { password: string }) {
  if (!password) return null;
  const { score, label, barClassName } = evaluatePasswordStrength(password);
  return (
    <div className="space-y-1">
      <div className="flex gap-1">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i <= score ? barClassName : "bg-muted"}`}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

/**
 * Cambiar la propia contraseña estando ya logueado. Usa el endpoint nativo
 * de Better Auth (`changePassword`, habilitado junto con `emailAndPassword`
 * en `src/lib/auth/index.ts` — no requiere plugin aparte ni correo saliente).
 * Pide la contraseña actual porque el usuario ya tiene sesión abierta; para
 * el caso de "perdí mi contraseña y no puedo entrar" sigue siendo
 * `scripts/reset-password.mjs` (requiere acceso al servidor).
 *
 * Colapsada por defecto, igual que la tarjeta de 2FA de abajo: mostrar tres
 * campos de contraseña siempre visibles en Ajustes no aporta nada y es más
 * superficie para un screenshot por encima del hombro.
 */
function ChangePasswordCard() {
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  function reset() {
    setOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
  }

  function generate() {
    const generated = generateSecurePassword();
    setNewPassword(generated);
    setConfirmPassword(generated);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (newPassword.length < 8) {
      setError("La nueva contraseña debe tener al menos 8 caracteres");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("La confirmación no coincide con la nueva contraseña");
      return;
    }

    setBusy(true);
    const { error: err } = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    });
    setBusy(false);

    if (err) {
      setError(err.message ?? "Contraseña actual incorrecta");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setOpen(false);
    setSuccess(true);
  }

  return (
    <CollapsibleSection title="Cambiar contraseña">
      <div>
        {!open ? (
          <div className="flex items-center justify-between">
            {success ? (
              <p className="text-sm text-success-text">Contraseña actualizada.</p>
            ) : (
              <span />
            )}
            <Button onClick={() => { setSuccess(false); setOpen(true); }}>
              Cambiar
            </Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={submit}>
            <div className="space-y-1.5">
              <Label htmlFor="current-password">Contraseña actual</Label>
              <PasswordInput
                id="current-password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                revealLabel="contraseña actual"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="new-password">Nueva contraseña</Label>
                <button
                  type="button"
                  onClick={generate}
                  className="text-xs font-medium text-brand hover:underline"
                >
                  Generar contraseña segura
                </button>
              </div>
              <PasswordInput
                id="new-password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                revealLabel="nueva contraseña"
              />
              <PasswordStrengthMeter password={newPassword} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirma la nueva contraseña</Label>
              <PasswordInput
                id="confirm-password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                revealLabel="confirmación de contraseña"
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={busy || !currentPassword || !newPassword || !confirmPassword}
              >
                {busy ? "Un momento…" : "Cambiar contraseña"}
              </Button>
              <Button type="button" variant="outline" onClick={reset}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </div>
    </CollapsibleSection>
  );
}

function browserOf(ua: string | null): string {
  if (!ua) return "Dispositivo desconocido";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Navegador";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS/.test(ua)
          ? "Mac"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

type AccessSession = {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  active: boolean;
};

/** Sesiones abiertas ahora y accesos de la última semana, de la propia cuenta. */
function SessionsCard() {
  const [list, setList] = useState<AccessSession[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  async function closeOthers() {
    if (!(await confirmDialog("Se cerrarán tus sesiones en todos los demás dispositivos. Esta seguirá abierta.", { confirmLabel: "Cerrar las demás", danger: true }))) return;
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.revokeOtherSessions();
    setBusy(false);
    if (err) setError(err.message ?? "No se pudieron cerrar las sesiones");
    else setReload((n) => n + 1);
  }

  async function closeAll() {
    if (!(await confirmDialog("Se cerrarán TODAS tus sesiones, incluida esta. Tendrás que iniciar sesión de nuevo.", { confirmLabel: "Cerrar todas", danger: true }))) return;
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.revokeSessions();
    setBusy(false);
    if (err) setError(err.message ?? "No se pudieron cerrar las sesiones");
    else window.location.href = "/login";
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/sessions")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { sessions?: AccessSession[] } | null) => {
        if (!cancelled) setList(d?.sessions ?? []);
      })
      .catch(() => {
        if (!cancelled) setList([]);
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
  const active = (list ?? []).filter((x) => x.active);

  const row = (x: AccessSession, showSeen: boolean) => (
    <li key={x.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
      <span className="font-medium">{browserOf(x.userAgent)}</span>
      <span className="text-xs text-text-3">
        {x.ipAddress ? `${x.ipAddress} · ` : ""}
        {showSeen ? `activa ${fmt(x.lastSeenAt)}` : fmt(x.createdAt)}
      </span>
    </li>
  );

  return (
    <>
      <CollapsibleSection
        title="Sesiones activas"
        summary={list === null ? undefined : `${active.length} ${active.length === 1 ? "sesión abierta" : "sesiones abiertas"}`}
      >
        {active.length === 0 ? (
          <p className="text-sm text-text-3">{list === null ? "Cargando…" : "Sin sesiones abiertas."}</p>
        ) : (
          <ul className="divide-y">{active.map((x) => row(x, true))}</ul>
        )}
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={busy || active.length < 2} onClick={closeOthers}>
            Cerrar las demás sesiones
          </Button>
          <Button disabled={busy || active.length === 0} onClick={closeAll}>
            Cerrar todas (incluida esta)
          </Button>
        </div>
      </CollapsibleSection>
      <CollapsibleSection
        title="Accesos de la última semana"
        summary={list === null ? undefined : `${list.length} ${list.length === 1 ? "acceso" : "accesos"}`}
      >
        {!list || list.length === 0 ? (
          <p className="text-sm text-text-3">{list === null ? "Cargando…" : "Sin accesos esta semana."}</p>
        ) : (
          <ul className="divide-y">{list.map((x) => row(x, false))}</ul>
        )}
      </CollapsibleSection>
    </>
  );
}

export function SecurityClient() {
  const { data: session, isPending } = authClient.useSession();
  const enabled = Boolean(
    (session?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled
  );

  const [step, setStep] = useState<"idle" | "password" | "setup" | "disable">(
    "idle"
  );
  const [password, setPassword] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reset() {
    setStep("idle");
    setPassword("");
    setQrDataUrl(null);
    setManualSecret(null);
    setBackupCodes(null);
    setCode("");
    setError(null);
  }

  async function startEnable() {
    setBusy(true);
    setError(null);
    const { data, error: err } = await authClient.twoFactor.enable({ password, method: "totp" });
    setBusy(false);
    if (err || !data || !("totpURI" in data)) {
      setError(err?.message ?? "Contraseña incorrecta");
      return;
    }
    const secretMatch = /secret=([^&]+)/.exec(data.totpURI);
    setManualSecret(secretMatch ? decodeURIComponent(secretMatch[1]!) : null);
    setBackupCodes(data.backupCodes);
    setQrDataUrl(await QRCode.toDataURL(data.totpURI));
    setStep("setup");
  }

  async function confirmEnable() {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.twoFactor.verifyTotp({ code });
    setBusy(false);
    if (err) {
      setError("Código incorrecto — revisa la hora de tu teléfono e intenta de nuevo");
      return;
    }
    reset();
  }

  async function confirmDisable() {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.twoFactor.disable({ password });
    setBusy(false);
    if (err) {
      setError(err.message ?? "Contraseña incorrecta");
      return;
    }
    reset();
  }

  if (isPending) return null;

  return (
    <div className="space-y-3">
      <CollapsibleSection title="Verificación en dos pasos" summary={enabled ? "Activada" : "Desactivada"}>
      <div className="space-y-4">
        {step === "idle" && (
          <div className="flex items-center justify-between">
            <p className={enabled ? "text-sm text-success-text" : "text-sm"}>
              Estado:{" "}
              <span className={enabled ? "font-semibold text-success" : "text-muted-foreground"}>
                {enabled ? "Activada" : "Desactivada"}
              </span>
            </p>
            <Button
              variant={enabled ? "outline" : "default"}
              onClick={() => setStep("password")}
            >
              {enabled ? "Desactivar" : "Activar"}
            </Button>
          </div>
        )}

        {step === "password" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="2fa-password">Confirma tu contraseña</Label>
              <Input
                id="2fa-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button
                disabled={busy || !password}
                onClick={enabled ? confirmDisable : startEnable}
              >
                {busy ? "Un momento…" : enabled ? "Desactivar" : "Continuar"}
              </Button>
              <Button variant="outline" onClick={reset}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {step === "setup" && qrDataUrl && (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold">1. Escanea este código con tu app</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL local, no hay optimización que aplicar */}
              <img src={qrDataUrl} alt="Código QR para configurar 2FA" className="mt-2 h-40 w-40" />
              {manualSecret && (
                <p className="mt-1 text-xs text-muted-foreground">
                  ¿No puedes escanear? Ingresa esta clave a mano:{" "}
                  <code className="font-mono">{manualSecret}</code>
                </p>
              )}
            </div>

            {backupCodes && (
              <div>
                <p className="text-sm font-semibold">
                  2. Guarda estos códigos de respaldo
                </p>
                <p className="text-xs text-muted-foreground">
                  Cada uno sirve UNA vez si pierdes el teléfono. No se vuelven a mostrar.
                </p>
                <div className="mt-2 grid grid-cols-2 gap-1 rounded-md border bg-muted/40 p-3 font-mono text-xs">
                  {backupCodes.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="2fa-code">3. Escribe el código de 6 dígitos de tu app</Label>
              <Input
                id="2fa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button disabled={busy || code.length !== 6} onClick={confirmEnable}>
                {busy ? "Verificando…" : "Confirmar y activar"}
              </Button>
              <Button variant="outline" onClick={reset}>
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </div>
      </CollapsibleSection>
      <ChangePasswordCard />
      <SessionsCard />
    </div>
  );
}

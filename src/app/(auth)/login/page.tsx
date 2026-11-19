"use client";

import { useState } from "react";
import { signIn } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/locale-provider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";

export default function LoginPage() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { data, error: err } = await signIn.email({ email, password, rememberMe: true });
    setLoading(false);
    if (err) {
      setError(
        err.status === 429
          ? t("Demasiados intentos. Espera unos minutos.")
          : t("Correo o contraseña incorrectos.")
      );
      return;
    }
    // Cuenta con 2FA: el cliente ya está navegando a /login/2fa
    // (onTwoFactorRedirect en lib/auth/client.ts) — no hay sesión aún.
    if ((data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) return;
    // Siempre al Dashboard tras un inicio de sesión nuevo (la URL directa o la sesión activa no pasan por aquí).
    // Navegación completa: una org sin plan redirige a /account desde el servidor,
    // y en una navegación suave eso dejaba la pantalla en blanco hasta recargar.
    window.location.assign("/dashboard");
  }

  return (
    <Card className="rounded-2xl border-border shadow-pop">
      <CardHeader className="pb-2 pt-6">
        <CardTitle className="text-[19px]">{t("Iniciar sesión")}</CardTitle>
        <p className="text-[13px] text-text-3">{t("Entra con tu cuenta del equipo")}</p>
      </CardHeader>
      <CardContent className="pb-6">
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">{t("Correo")}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">{t("Contraseña")}</Label>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? t("Entrando…") : t("Entrar")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

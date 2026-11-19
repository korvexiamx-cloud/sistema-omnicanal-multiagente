"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Segundo paso del login cuando la cuenta tiene 2FA activo — `signIn.email`
 * ya dejó una cookie temporal (no una sesión) tras validar la contraseña;
 * esta pantalla solo pide el código y, si falla, un código de respaldo.
 */
export default function LoginTwoFactorPage() {
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    // trustDevice en false a propósito: el 2FA se pide en CADA inicio de sesión, sin «recordar este dispositivo».
    const { error: err } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice: false })
      : await authClient.twoFactor.verifyTotp({ code, trustDevice: false });
    setLoading(false);
    if (err) {
      setError(
        useBackup
          ? "Código de respaldo incorrecto o ya usado"
          : "Código incorrecto"
      );
      return;
    }
    window.location.assign("/dashboard");
  }

  return (
    <Card className="rounded-2xl border-border shadow-pop">
      <CardHeader className="pb-2 pt-6">
        <CardTitle className="text-[19px]">Iniciar sesión</CardTitle>
      </CardHeader>
      <CardContent className="pb-6">
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="code">{useBackup ? "Código de respaldo" : "Código de verificación"}</Label>
            <p className="text-[13px] text-text-3">
              {useBackup
                ? "Escribe uno de los códigos de respaldo que guardaste (se usa una sola vez)."
                : "Abre tu app autenticadora e ingresa el código de 6 dígitos."}
            </p>
            <Input
              id="code"
              key={useBackup ? "backup" : "totp"}
              className="font-mono"
              inputMode={useBackup ? "text" : "numeric"}
              autoComplete="one-time-code"
              placeholder={useBackup ? "XXXXX-XXXXX" : "123456"}
              autoFocus
              maxLength={useBackup ? 12 : 6}
              value={code}
              onChange={(e) =>
                setCode(useBackup ? e.target.value.trim() : e.target.value.replace(/\D/g, ""))
              }
              required
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading || !code}>
            {loading ? "Verificando…" : "Verificar"}
          </Button>
          <button
            type="button"
            className="w-full text-center text-[13px] text-text-3 hover:underline"
            onClick={() => {
              setUseBackup((v) => !v);
              setCode("");
              setError(null);
            }}
          >
            {useBackup ? "Usar código de la app" : "Perdí mi teléfono, usar código de respaldo"}
          </button>
          <Button type="button" variant="outline" className="w-full" onClick={() => window.location.assign("/login")}>
            Volver
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";

type Info = { businessName: string; ownerName: string; email: string; trialDays: number };

function ActivateForm() {
  const token = useSearchParams().get("token") ?? "";
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "invalid" | "done">("loading");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/public/signup/activation?token=${encodeURIComponent(token)}`);
      const data = (await res.json().catch(() => ({}))) as Partial<Info>;
      if (cancelled) return;
      if (res.ok && data.email) {
        setInfo({ businessName: data.businessName ?? "", ownerName: data.ownerName ?? "", email: data.email, trialDays: data.trialDays ?? 7 });
        setState("ready");
      } else {
        setState("invalid");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/public/signup/activation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    setBusy(false);
    if (!res.ok) {
      setError(data.error?.message ?? "No se pudo activar la cuenta.");
      return;
    }
    setState("done");
  }

  if (state === "loading") {
    return (
      <Card className="shadow-md">
        <CardContent className="py-8 text-center text-sm text-muted-foreground">Verificando tu enlace…</CardContent>
      </Card>
    );
  }
  if (state === "invalid") {
    return (
      <Card className="shadow-md">
        <CardHeader>
          <CardTitle>Enlace no válido</CardTitle>
          <CardDescription>El enlace venció, ya se usó o no existe. Escríbenos y te mandamos uno nuevo.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/login" className="text-sm text-primary hover:underline">
            Ir a iniciar sesión
          </Link>
        </CardContent>
      </Card>
    );
  }
  if (state === "done") {
    return (
      <Card className="shadow-md">
        <CardHeader>
          <CardTitle>¡Tu cuenta está lista!</CardTitle>
          <CardDescription>Tu prueba de {info?.trialDays} días ya empezó. Inicia sesión con {info?.email}.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/login" className="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
            Iniciar sesión
          </Link>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card className="shadow-md">
      <CardHeader>
        <CardTitle>Activa tu cuenta</CardTitle>
        <CardDescription>
          {info?.businessName} fue aprobado. Elige tu contraseña para entrar con {info?.email}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="password">Contraseña</Label>
            <PasswordInput id="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="text-xs text-muted-foreground">Mínimo 8 caracteres, con letras y números.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm">Repite la contraseña</Label>
            <PasswordInput id="confirm" autoComplete="new-password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Activando…" : "Activar mi cuenta"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function ActivatePage() {
  return (
    <Suspense fallback={null}>
      <ActivateForm />
    </Suspense>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { Lock, LogOut } from "lucide-react";
import { signOut } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";

/**
 * Pantalla que ve el dueño de una organización-cliente cuando el súper-admin
 * de instancia pausó su servicio (falta de pago). Sus credenciales siguen
 * siendo válidas — por eso no es un 401/login, es un aviso explícito.
 */
export function SuspendedScreen({ reason }: { reason: string | null }) {
  const router = useRouter();

  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-subtle px-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-warning-tint text-warning-text">
        <Lock className="h-6 w-6" strokeWidth={1.7} />
      </span>
      <div className="max-w-sm space-y-1.5">
        <h1 className="text-[17px] font-bold tracking-tight">
          Servicio suspendido
        </h1>
        <p className="text-sm text-muted-foreground">
          Tu acceso al CRM está pausado por falta de pago. Contacta a quien te
          dio de alta para reactivarlo.
        </p>
        {reason && (
          <p className="rounded-md border bg-card p-2.5 text-xs text-text-2">
            {reason}
          </p>
        )}
      </div>
      <Button
        variant="outline"
        onClick={async () => {
          await signOut();
          router.push("/login");
          router.refresh();
        }}
      >
        <LogOut className="h-4 w-4" strokeWidth={1.7} />
        Cerrar sesión
      </Button>
    </div>
  );
}

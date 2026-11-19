"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";

/**
 * «Actualizar nombre y foto» (Messenger e Instagram): vuelve a preguntarle a Meta ahora y dice, con palabras, qué pasó. Si
 * Meta no entrega el perfil (lo común: a la app le falta el acceso avanzado en Meta), el mensaje lo explica en vez de dejar
 * un «Contacto de Messenger» sin saber por qué.
 */
export function RefreshProfileButton({ contactId }: { contactId: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function run() {
    setBusy(true);
    setResult(null);
    const res = await fetch(`/api/contacts/${contactId}/refresh-profile`, { method: "POST" }).catch(() => null);
    setBusy(false);
    const data = (await res?.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    setResult({ ok: Boolean(res?.ok && data?.ok), message: data?.message ?? "No se pudo consultar a Meta. Intenta de nuevo." });
  }

  return (
    <div className="mt-2 text-xs">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        className="inline-flex items-center gap-1.5 text-brand-text hover:underline disabled:opacity-50"
      >
        <RefreshCw className={busy ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} strokeWidth={1.8} />
        {busy ? "Consultando a Meta…" : "Actualizar nombre y foto"}
      </button>
      {result && (
        <p className={result.ok ? "mt-1 text-success-text" : "mt-1 text-text-2"} role="status">
          {result.message}
        </p>
      )}
    </div>
  );
}

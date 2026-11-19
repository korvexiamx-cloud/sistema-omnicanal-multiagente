"use client";

import { useCallback, useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { requestNavRefresh } from "@/lib/nav-counters";

type Open = { id: string; question: string; context: string; createdAt: string };

/**
 * «Ayúdame»: cuando el agente no sabe un dato del negocio le avisa al cliente que lo confirma y deja aquí la
 * pregunta. Quien atiende la contesta y el agente se lo redacta al cliente con su tono.
 */
export function ConsultationCard({
  conversationId,
  aiActive,
  refreshKey,
}: {
  conversationId: string;
  /** La IA contesta en esta conversación; si no, nadie le llevaría la respuesta al cliente. */
  aiActive: boolean;
  refreshKey: number;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/conversations/${conversationId}/consultation`).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { consultation: Open | null } | null) : null;
    setOpen(data?.consultation ?? null);
  }, [conversationId]);

  useEffect(() => {
    setAnswer("");
    setError(null);
    void load();
  }, [load, refreshKey]);

  async function send(method: "POST" | "DELETE") {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/conversations/${conversationId}/consultation`, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "POST" ? JSON.stringify({ answer }) : undefined,
    }).catch(() => null);
    setBusy(false);
    if (res?.ok || res?.status === 409) {
      setAnswer("");
      setOpen(null);
      requestNavRefresh();
      return;
    }
    const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
    setError(data?.error?.message ?? "No se pudo enviar; intenta de nuevo");
  }

  if (!open) return null;
  return (
    <section className="space-y-2 border-b border-brand-soft bg-brand-tint p-4 text-xs">
      <p className="flex items-center gap-1.5 font-bold text-brand-fg">
        <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} /> El agente necesita tu ayuda
      </p>
      <p className="text-foreground">«{open.question}»</p>
      {open.context && <p className="text-text-3">{open.context}</p>}
      {aiActive ? (
        <>
          <Textarea
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="Escribe el dato; el agente se lo dirá al cliente con sus palabras"
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !answer.trim()} onClick={() => void send("POST")}>
              Responder
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send("DELETE")}>
              Cerrar sin responder
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-text-2">La IA está en pausa en esta conversación: respóndele tú al cliente en el chat.</p>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send("DELETE")}>
            Marcar como resuelta
          </Button>
        </>
      )}
      {error && <p className="text-danger-text">{error}</p>}
    </section>
  );
}

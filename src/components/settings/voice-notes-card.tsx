"use client";
import { OperatorText } from "@/components/operator-provider";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MAX_VOICE_FALLBACK_LENGTH } from "@/lib/voice-notes";
import { cn } from "@/lib/utils";

type AudioSettings = {
  enabled: boolean;
  active: boolean;
  /** La key que se usa es la de Proveedor de IA (solo si esa conexión es OpenAI). */
  usingAiKey: boolean;
  aiProvider: "openai" | "anthropic" | "openrouter" | null;
  keyLast4: string | null;
  keyConfigured: boolean;
  instanceKey: boolean;
  fallbackText: string | null;
  defaultFallbackText: string;
  /** `null` = sin preferencia del negocio; hereda `instanceVoiceReplies`. */
  voiceRepliesEnabled: boolean | null;
  instanceVoiceReplies: boolean;
  ttsModel: string | null;
  ttsVoice: string | null;
  defaultTtsModel: string;
  defaultTtsVoice: string;
  /** Quién genera la voz de las respuestas; lo fijal operador al cargar (o quitar) la key de Fish Audio. */
  ttsProvider: "openai" | "fish";
  fish: {
    keyConfigured: boolean;
    voiceId: string | null;
    model: string | null;
    defaultModel: string;
    models: string[];
    ready: boolean;
  };
};

/**
 * Notas de voz (Ajustes → IA): cada negocio decide si su agente entiende los
 * audios. Reusa la API key de IA que cargal operador (solo funciona con
 * OpenAI, que es quien transcribe) — ya no pide una key de audio aparte.
 */
export function VoiceNotesCard() {
  const [data, setData] = useState<AudioSettings | null>(null);
  const [fallback, setFallback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/audio").catch(() => null);
    if (!res?.ok) return;
    const json = (await res.json()) as AudioSettings;
    setData(json);
    setFallback(json.fallbackText ?? "");
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function put(body: Record<string, unknown>, okMessage: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    const res = await fetch("/api/settings/audio", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const err = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(err?.error?.message ?? "No se pudo guardar");
      return false;
    }
    setSavedMsg(okMessage);
    await refetch();
    return true;
  }

  // Autoguardado del mensaje: un segundo después de dejar de escribir. No relee al servidor (eso pisaría lo que se
  // sigue tecleando): solo actualiza lo guardado en memoria.
  useEffect(() => {
    if (!data) return;
    const value = fallback.trim() || null;
    if (value === (data.fallbackText ?? null)) return;
    const timer = setTimeout(async () => {
      setError(null);
      const res = await fetch("/api/settings/audio", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fallbackText: value }),
      }).catch(() => null);
      if (!res?.ok) {
        const err = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(err?.error?.message ?? "No se pudo guardar el mensaje");
        return;
      }
      setData((d) => (d ? { ...d, fallbackText: value } : d));
      setSavedMsg("Mensaje guardado ✓");
    }, 1000);
    return () => clearTimeout(timer);
  }, [fallback, data]);

  if (!data) return null;

  const hasKey = data.keyConfigured;

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="flex flex-1 items-start gap-2 text-left"
            >
              <div className="flex-1">
                <CardTitle>Notas de voz</CardTitle>
              </div>
              <ChevronDown
                className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                  expanded ? "rotate-180" : ""
                }`}
              />
            </button>
            <button
              role="switch"
              aria-checked={data.enabled}
              aria-label="Entender notas de voz"
              disabled={busy}
              onClick={() =>
                void put(
                  { enabled: !data.enabled },
                  data.enabled ? "Notas de voz apagadas" : "Notas de voz encendidas"
                )
              }
              className={cn(
                "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
                data.enabled ? "bg-brand" : "bg-border-strong"
              )}
            >
              <span
                className={cn(
                  "absolute left-0 top-0.5 h-5 w-5 rounded-full bg-knob shadow-sm transition-transform",
                  data.enabled ? "translate-x-5" : "translate-x-0.5"
                )}
              />
            </button>
          </div>
        </CardHeader>
        {expanded && (
          <CardContent className="space-y-4">
            {data.enabled && !hasKey && (
              <p className="rounded-md border border-warning-soft bg-warning-tint px-3 py-2 text-sm text-warning-text">
                <OperatorText text="{operadorCorto} aún no activa la API de audio en tu cuenta. Mientras tanto, a tus clientes se les manda el mensaje de abajo." />
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="audio-fallback">Mensaje cuando no se puede escuchar un audio</Label>
              <Textarea
                id="audio-fallback"
                rows={3}
                maxLength={MAX_VOICE_FALLBACK_LENGTH}
                placeholder={data.defaultFallbackText}
                value={fallback}
                onChange={(e) => setFallback(e.target.value)}
              />
              <p className="text-xs text-text-3">
                Se manda si las notas de voz están apagadas, no hay key o el audio no se pudo
                transcribir. Déjalo vacío para usar el texto por defecto ({fallback.length}/
                {MAX_VOICE_FALLBACK_LENGTH}).
              </p>
              <div className="flex gap-2">
                <span className="self-center text-xs text-text-3">Se guarda solo al dejar de escribir.</span>
                {data.fallbackText && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void put({ fallbackText: null }, "Se restauró el texto por defecto")}
                  >
                    Usar el de por defecto
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <Label>Responder con nota de voz</Label>
                  <p className="text-xs text-text-3">
                    Si el cliente te escribió con un audio, el agente le contesta también con
                    uno (además del texto). El consumo de voz aparece en Consumo de IA.
                  </p>
                </div>
                <button
                  role="switch"
                  aria-checked={data.voiceRepliesEnabled ?? data.instanceVoiceReplies}
                  aria-label="Responder con nota de voz"
                  disabled={busy || !hasKey}
                  onClick={() =>
                    void put(
                      { voiceRepliesEnabled: !(data.voiceRepliesEnabled ?? data.instanceVoiceReplies) },
                      data.voiceRepliesEnabled ?? data.instanceVoiceReplies
                        ? "Respuesta con voz apagada"
                        : "Respuesta con voz encendida"
                    )
                  }
                  className={cn(
                    "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
                    (data.voiceRepliesEnabled ?? data.instanceVoiceReplies) ? "bg-brand" : "bg-border-strong"
                  )}
                >
                  <span
                    className={cn(
                      "absolute left-0 top-0.5 h-5 w-5 rounded-full bg-knob shadow-sm transition-transform",
                      (data.voiceRepliesEnabled ?? data.instanceVoiceReplies)
                        ? "translate-x-5"
                        : "translate-x-0.5"
                    )}
                  />
                </button>
              </div>
              {data.voiceRepliesEnabled === null && (
                <p className="text-xs text-text-3">
                  Automático: sigue el interruptor de la instancia (
                  {data.instanceVoiceReplies ? "encendido" : "apagado"}). Usa el switch para
                  decidirlo explícito para este negocio.
                </p>
              )}
              {/* El modelo y la voz (OpenAI o Fish Audio) los fijal operador desde el administrador. */}
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}
            {savedMsg && !error && <p className="text-xs text-primary">{savedMsg} ✓</p>}
          </CardContent>
        )}
      </Card>
    </>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ClientRegistryCard } from "@/components/agent/client-registry-card";
import {
  CLIENT_EXTRA_INFO_MAX,
  CLIENT_SUPPORT_PROMPT_MAX,
  parseClientConfig,
  type ClientConfig,
} from "@/lib/client-config";
import { cn } from "@/lib/utils";

/**
 * Modo clientes: lo que el agente puede darle a un CLIENTE (contacto ya registrado como tal) y cómo se le reconoce.
 * Misma estructura que Modo staff: tarjetas contraídas, interruptor Encendido y autoguardado. POR AGENTE: se guarda en
 * el agente que se está editando. Primer paso: solo configuración, el agente todavía no la usa en sus respuestas.
 */
export function ClientModeTab() {
  const [config, setConfig] = useState<ClientConfig | null>(null);

  const load = useCallback(async () => {
    const p = await fetch("/api/agent/profile").catch(() => null);
    if (p?.ok) setConfig(parseClientConfig(((await p.json()) as { profile?: { clientConfig?: unknown } }).profile?.clientConfig));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Autoguardado: cada cambio se guarda solo (sin botón).
  const { status, retry } = useAutosave({
    value: config,
    ready: config !== null,
    save: async (v) => {
      if (!v) return true;
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientConfig: v }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
  });

  if (!config) return <p className="text-sm text-muted-foreground">Cargando…</p>;

  const set = (patch: Partial<ClientConfig>) => setConfig((c) => (c ? { ...c, ...patch } : c));
  return (
    <div className="w-full space-y-5">
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border-strong bg-card p-4 shadow-sm">
        <div className="min-w-0">
          <p className="text-sm font-semibold uppercase">Modo clientes de este agente</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Registra a tus clientes con su ID en cada canal (una sola vez). Cuando uno escribe, el agente lo reconoce solo,
            deja de vender y sigue el prompt de soporte que escribas aquí, con los datos de su cuenta. Apagado, nada
            cambia.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-sm text-muted-foreground">{config.enabled ? "Encendido" : "Apagado"}</span>
          <button
            role="switch"
            aria-checked={config.enabled}
            aria-label="Modo clientes encendido"
            onClick={() => set({ enabled: !config.enabled })}
            className={cn("relative h-6 w-11 rounded-full transition-colors", config.enabled ? "bg-primary" : "bg-switch-off")}
          >
            <span
              className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-knob shadow-sm transition-transform ${
                config.enabled ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
      </div>

      <CollapsibleSection
        title="Prompt de soporte para clientes"
        summary={config.supportPrompt.trim() ? `${config.supportPrompt.trim().length} caracteres` : "Vacío: sin prompt el modo no hace nada"}
      >
        <p className="text-sm text-muted-foreground">
          Lo que el agente sigue EN LUGAR del prompt normal con un cliente verificado: tono de soporte, qué puede
          resolver y cuándo pasa con una persona. El conocimiento, las fuentes (archivos, páginas, NocoDB) y el
          catálogo siguen disponibles igual que siempre.
        </p>
        <Label htmlFor="client-support-prompt">Prompt de soporte</Label>
        <Textarea
          id="client-support-prompt"
          rows={10}
          maxLength={CLIENT_SUPPORT_PROMPT_MAX}
          placeholder="Eres [nombre], del área de soporte de [negocio]. Ayudas a clientes que ya compraron: revisa su cuenta, resuelve dudas y pasa con una persona si no puedes. No vendes."
          value={config.supportPrompt}
          onChange={(e) => set({ supportPrompt: e.target.value })}
        />
      </CollapsibleSection>

      <ClientRegistryCard />

      <CollapsibleSection
        title="Información solo para clientes"
        summary={config.extraInfo.trim() ? `${config.extraInfo.trim().length} caracteres` : "Sin información extra"}
      >
        <p className="text-sm text-muted-foreground">
          Lo que quieres que sepan solo tus clientes verificados: una promoción, una condición especial, un contacto
          directo…
        </p>
        <Label htmlFor="client-extra-info">Información extra</Label>
        <Textarea
          id="client-extra-info"
          rows={5}
          maxLength={CLIENT_EXTRA_INFO_MAX}
          value={config.extraInfo}
          onChange={(e) => set({ extraInfo: e.target.value })}
        />
      </CollapsibleSection>

      <div className="flex h-4 items-center">
        <SaveIndicator status={status} onRetry={retry} />
      </div>
    </div>
  );
}

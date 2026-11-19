"use client";

import { useState } from "react";

export type AgentMode = "legacy" | "agent";

/**
 * Interruptor del MODO AGENTE (por agente). Apagado de fábrica = modo clásico: el código resuelve primero agenda,
 * horario, equipo, servicios y cortesías, y solo lo demás pasa al modelo. Encendido: el modelo decide todo eso con sus
 * acciones; el código conserva las barreras duras (bloqueo, suspensión, ventana de WhatsApp, bajas, traspaso a una
 * persona, guardia de precios y validación de cada horario).
 */
export function AgentModeCard({ value, onChange }: { value: AgentMode; onChange: (next: AgentMode) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      await onChange(next ? "agent" : "legacy");
    } catch {
      setError("No se pudo guardar. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-4 rounded-lg border border-border-strong bg-card p-4 shadow-sm sm:p-5">
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-border-strong"
          checked={value === "agent"}
          disabled={saving}
          onChange={(e) => void change(e.target.checked)}
        />
        <span>
          <span className="font-medium">Modo agente (experimental)</span>
          <span className="block text-xs text-muted-foreground">
            El agente decide por sí mismo cómo atender citas, horario, equipo, servicios y mensajes de cortesía, en vez de
            seguir atajos fijos. Las bajas, el traspaso a una persona, los precios y la disponibilidad real de la agenda
            siguen protegidos. Pruébalo en «Probar agente» antes de dejarlo encendido; apágalo para volver al modo de siempre.
          </span>
        </span>
      </label>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

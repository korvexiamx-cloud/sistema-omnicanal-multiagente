"use client";

import { CHANNEL_LABEL, CHANNEL_ORDER, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { cn } from "@/lib/utils";

/**
 * Agente de IA → Comportamiento: en qué canales responde la IA. Cada canal se enciende o se apaga por
 * separado, o todos juntos. En un canal apagado el cliente igual escribe y una persona le contesta
 * desde la Bandeja; la IA no responde ni manda seguimientos ahí.
 */
export function AiChannelsCard({
  channels = CHANNEL_ORDER,
  disabled,
  onChange,
}: {
  /** Canales que tiene este negocio (los demás ni se muestran). */
  channels?: readonly Channel[];
  /** Canales donde la IA NO responde. */
  disabled: string[];
  onChange: (next: string[]) => void;
}) {
  const off = new Set(disabled);
  const allOn = channels.every((c) => !off.has(c));
  const allOff = channels.every((c) => off.has(c));

  function toggle(c: Channel) {
    onChange(off.has(c) ? disabled.filter((x) => x !== c) : [...disabled, c]);
  }

  const onCount = channels.filter((c) => !off.has(c)).length;
  const summary = allOn
    ? "La IA responde en todos los canales"
    : allOff
      ? "La IA está apagada en todos los canales"
      : `La IA responde en ${onCount} de ${channels.length} canales`;

  return (
    <CollapsibleSection title="Canales donde responde la IA" summary={summary} className="mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 text-xs text-text-3">
          Apaga la IA en los canales donde prefieres atender tú. Ahí el cliente igual escribe y le contesta una persona; la IA
          no responde ni manda seguimientos.
        </p>
        <div className="flex shrink-0 gap-1.5">
          <Button variant="outline" size="sm" disabled={allOn} onClick={() => onChange(disabled.filter((x) => !channels.includes(x as Channel)))}>
            Encender todos
          </Button>
          <Button variant="outline" size="sm" disabled={allOff} onClick={() => onChange([...new Set([...disabled, ...channels])])}>
            Apagar todos
          </Button>
        </div>
      </div>
      <ul className="divide-y rounded-md border">
        {channels.map((c) => {
          const on = !off.has(c);
          return (
            <li key={c} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="flex items-center gap-2 text-sm font-medium">
                <ChannelBadge channel={c} />
                {CHANNEL_LABEL[c]}
              </span>
              <span className="flex items-center gap-2">
                <span className="text-xs text-text-3">{on ? "La IA responde" : "Solo personas"}</span>
                <button
                  role="switch"
                  aria-checked={on}
                  aria-label={`IA en ${CHANNEL_LABEL[c]}`}
                  onClick={() => toggle(c)}
                  className={cn(
                    "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors",
                    on ? "bg-brand" : "bg-border-strong"
                  )}
                >
                  <span
                    className={cn("h-4 w-4 rounded-full bg-knob shadow-sm transition-transform", on ? "translate-x-4" : "translate-x-0")}
                  />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </CollapsibleSection>
  );
}

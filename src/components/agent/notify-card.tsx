"use client";

import { useCallback, useEffect, useState } from "react";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { NOTIFY_EVENTS, parseNotifyConfig, type NotifyConfig, type NotifyEventConfig, type NotifyEventId } from "@/lib/notify-config";
import { cn } from "@/lib/utils";

type Team = { id: string; name: string };
type Person = { id: string; userId: string; name: string; telegramId: string | null };

/**
 * Avisos por Telegram: cuándo le llega un mensaje del sistema a la gente del equipo (una cita nueva, un pago, un
 * cliente que necesita ayuda) y a quién. Requiere el bot de Telegram conectado y el Telegram ID de cada persona
 * (más abajo, en esta misma pantalla).
 */
export function NotifyCard() {
  const [cfg, setCfg] = useState<NotifyConfig | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [people, setPeople] = useState<Person[]>([]);

  const load = useCallback(async () => {
    const [p, t, s] = await Promise.all([
      fetch("/api/agent/profile").catch(() => null),
      fetch("/api/settings/teams").catch(() => null),
      fetch("/api/agent/staff").catch(() => null),
    ]);
    if (p?.ok) setCfg(parseNotifyConfig(((await p.json()) as { profile?: { notifyConfig?: unknown } }).profile?.notifyConfig));
    if (t?.ok) setTeams(((await t.json()) as { teams?: Team[] }).teams ?? []);
    if (s?.ok) setPeople(((await s.json()) as { staff?: Person[] }).staff ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Autoguardado: cada cambio se guarda solo (sin botón) y el indicador dice cómo va.
  const { status, retry } = useAutosave({
    value: cfg,
    ready: cfg !== null,
    save: async (v) => {
      if (!v) return true;
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notifyConfig: v }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
  });

  if (!cfg) return null;

  function patch(id: NotifyEventId, next: Partial<NotifyEventConfig>) {
    setCfg((c) => (c ? { ...c, [id]: { ...c[id], ...next } } : c));
  }

  function toggle(list: string[], value: string): string[] {
    return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  }

  const chip = (on: boolean) =>
    cn(
      "rounded-full border px-2.5 py-[3px] text-xs font-medium transition-colors",
      on ? "border-brand bg-brand text-brand-fg" : "border-border-strong bg-background text-text-2 hover:border-text-3"
    );
  const withoutTelegram = people.filter((p) => !p.telegramId).length;

  return (
    <CollapsibleSection
      title="Avisos por Telegram"
      summary={`${NOTIFY_EVENTS.filter((ev) => cfg[ev.id].enabled).length} de ${NOTIFY_EVENTS.length} avisos activos`}
    >
      <p className="text-sm text-muted-foreground">
        Mensajes automáticos al Telegram de tu equipo cuando pasa algo importante. Cada quien los recibe si tiene su
        Telegram ID guardado (abajo) y el bot de Telegram del negocio está conectado.
        {withoutTelegram > 0 && ` Hoy ${withoutTelegram} ${withoutTelegram === 1 ? "persona no tiene" : "personas no tienen"} Telegram ID.`}
      </p>

      {NOTIFY_EVENTS.map((ev, i) => {
        const c = cfg[ev.id];
        const firstOfGroup = i === 0 || NOTIFY_EVENTS[i - 1]!.group !== ev.group;
        return (
          <div key={ev.id} className="space-y-2">
            {firstOfGroup && (
              <p className="pt-2 text-xs font-medium uppercase tracking-wide text-text-3">{ev.group}</p>
            )}
            <div className="space-y-2 rounded-lg border p-3">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={c.enabled} onChange={(e) => patch(ev.id, { enabled: e.target.checked })} />
              <span>
                <span className="block text-sm font-medium">{ev.label}</span>
                <span className="block text-xs text-muted-foreground">{ev.hint}</span>
              </span>
            </label>
            {c.enabled && (
              <div className="space-y-2 pl-6">
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  <label className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={c.owner} onChange={(e) => patch(ev.id, { owner: e.target.checked })} />
                    El propietario
                  </label>
                  <label className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={c.assigned} onChange={(e) => patch(ev.id, { assigned: e.target.checked })} />
                    Quien lo atiende
                  </label>
                </div>
                {teams.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">Equipos:</span>
                    {teams.map((t) => (
                      <button key={t.id} type="button" aria-pressed={c.teamIds.includes(t.id)} className={chip(c.teamIds.includes(t.id))} onClick={() => patch(ev.id, { teamIds: toggle(c.teamIds, t.id) })}>
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
                {people.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">Personas:</span>
                    {people.map((p) => (
                      <button key={p.id} type="button" aria-pressed={c.userIds.includes(p.userId)} className={chip(c.userIds.includes(p.userId))} onClick={() => patch(ev.id, { userIds: toggle(c.userIds, p.userId) })}>
                        {p.name}
                        {!p.telegramId && " (sin Telegram)"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            </div>
          </div>
        );
      })}

      <div className="flex h-4 items-center">
        <SaveIndicator status={status} onRetry={retry} />
      </div>
    </CollapsibleSection>
  );
}

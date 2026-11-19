"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Team = { professionals: { id: string; name: string; active: boolean }[]; assigned: string[] };

/**
 * «Lo atienden»: qué personas del equipo ofrecen este artículo (un corte
 * específico, un blanqueamiento…). Sin nadie marcado lo atiende todo el equipo.
 * Cada clic se guarda al instante.
 */
export function CatalogTeamPicker({ itemId }: { itemId: string }) {
  const [team, setTeam] = useState<Team | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/catalog/${itemId}/team`)
      .then((r) => (r.ok ? (r.json() as Promise<Team>) : null))
      .then((t) => {
        if (alive && t) setTeam(t);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [itemId]);

  if (!team) return null;
  const pros = team.professionals.filter((p) => p.active);
  // Con una sola persona no hay a quién repartir.
  if (pros.length < 2) return null;

  async function save(next: string[]) {
    const prev = team;
    setTeam((t) => (t ? { ...t, assigned: next } : t));
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/catalog/${itemId}/team`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ professionalIds: next.length ? next : null }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      setTeam(prev);
      return setError("No se pudo guardar; inténtalo de nuevo.");
    }
    setTeam((await res.json()) as Team);
  }

  const all = team.assigned.length === 0;
  const chip = (on: boolean) =>
    cn(
      "rounded-full border px-2.5 py-[3px] text-xs font-medium transition-colors disabled:opacity-60",
      on ? "border-brand bg-brand text-brand-fg" : "border-border-strong bg-background text-text-2 hover:border-text-3"
    );

  return (
    <div className="mt-1.5 space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">Lo atienden:</span>
        <button type="button" disabled={saving} className={chip(all)} onClick={() => void save([])}>
          Todo el equipo
        </button>
        {pros.map((p) => {
          const on = team.assigned.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              disabled={saving}
              className={chip(on)}
              aria-pressed={on}
              onClick={() => void save(on ? team.assigned.filter((id) => id !== p.id) : [...team.assigned, p.id])}
            >
              {p.name}
            </button>
          );
        })}
      </div>
      {!all && (
        <p className="text-xs text-muted-foreground">
          Solo {team.assigned.length === 1 ? "esta persona lo atiende" : `estas ${team.assigned.length} personas lo atienden`}: las citas de este servicio solo se ofrecen con ellas y el agente así lo dice.
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

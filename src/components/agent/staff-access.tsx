"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { STAFF_TOPICS, topicEnabled, type StaffConfig, type StaffTopicId } from "@/lib/staff-config";
import { cn } from "@/lib/utils";

type Team = { id: string; name: string; userIds: string[] };
type Person = { id: string; userId: string; name: string };

/**
 * «Quién puede consultar qué»: por defecto todo el equipo puede lo marcado arriba. Aquí se afina por equipo y, si
 * hace falta, por persona (la persona gana sobre su equipo). «Usar lo de arriba» = no se personaliza.
 */
export function StaffAccess({
  config,
  onChange,
}: {
  config: StaffConfig;
  onChange: (next: StaffConfig) => void;
}) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [people, setPeople] = useState<Person[]>([]);

  useEffect(() => {
    void fetch("/api/settings/teams")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { teams?: Team[] } | null) => setTeams(d?.teams ?? []))
      .catch(() => {});
    void fetch("/api/agent/staff")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { staff?: Person[] } | null) => setPeople(d?.staff ?? []))
      .catch(() => {});
  }, []);

  const general = STAFF_TOPICS.filter((t) => topicEnabled(config, t.id)).map((t) => t.id);

  function setList(kind: "teams" | "people", id: string, list: StaffTopicId[] | null) {
    const next = { ...config[kind] };
    if (list === null) delete next[id];
    else next[id] = list;
    onChange({ ...config, [kind]: next });
  }

  if (teams.length === 0 && people.length === 0) return null;

  return (
    <div className="space-y-3 border-t pt-3">
      <div>
        <h4 className="text-sm font-semibold uppercase">Quién puede consultar qué</h4>
        <p className="mt-1 text-sm text-muted-foreground">
          Por defecto cada persona puede lo marcado arriba. Personaliza por equipo y, si hace falta, por persona: lo de la
          persona gana sobre lo de su equipo.
        </p>
      </div>
      {teams.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-text-3">Por equipo</p>
          {teams.map((t) => (
            <AccessRow
              key={t.id}
              title={t.name}
              subtitle={`${t.userIds.length} ${t.userIds.length === 1 ? "persona" : "personas"}`}
              list={config.teams[t.id] ?? null}
              general={general}
              onChange={(l) => setList("teams", t.id, l)}
            />
          ))}
        </div>
      )}
      {people.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-text-3">Por persona</p>
          {people.map((p) => {
            const mine = teams.filter((t) => t.userIds.includes(p.userId));
            return (
              <AccessRow
                key={p.id}
                title={p.name}
                subtitle={mine.length ? mine.map((t) => t.name).join(", ") : "Sin equipo"}
                list={config.people[p.id] ?? null}
                general={general}
                onChange={(l) => setList("people", p.id, l)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function AccessRow({
  title,
  subtitle,
  list,
  general,
  onChange,
}: {
  title: string;
  subtitle: string;
  /** null = usa lo general. */
  list: StaffTopicId[] | null;
  general: StaffTopicId[];
  onChange: (next: StaffTopicId[] | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const custom = list !== null;
  return (
    <div className="rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-3 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold uppercase">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {subtitle} · {custom ? `${list.length} consultas (personalizado)` : "usa lo general"}
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-2 border-t p-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={!custom} onChange={() => onChange(null)} />
            Usar lo de arriba
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={custom} onChange={() => onChange(list ?? general)} />
            Personalizar
          </label>
          {custom && (
            <div className="grid gap-1.5 pl-6 sm:grid-cols-2">
              {STAFF_TOPICS.map((def) => (
                <label key={def.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={list.includes(def.id)}
                    onChange={(e) =>
                      onChange(e.target.checked ? [...list, def.id] : list.filter((x) => x !== def.id))
                    }
                  />
                  {def.label}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

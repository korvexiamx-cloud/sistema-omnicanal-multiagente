"use client";

import { useCallback, useEffect, useState } from "react";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { MemberPhotoButton } from "@/components/settings/member-photo-button";
import type { ProProfile } from "@/components/settings/member-profile";
import { ProAgendaPanel } from "@/components/settings/pro-agenda-panel";
import { invalidateCache } from "@/lib/client-cache";
import { ProfileEditor } from "@/components/settings/profile-editor";
import { MemberHistoryPanel } from "@/components/team/member-history-panel";
import type { MemberProfileDto, ProProfileConfig } from "@/lib/pro-profile";
import { ROLE_LABEL } from "@/lib/roles";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Member = {
  /** Foto de su perfil (null = iniciales). */
  photoUrl?: string | null;
  /** Rol configurable asignado (024). */
  roleId?: string | null;
  roleName?: string;
  id: string;
  userId: string;
  role: string;
  name: string;
  email: string;
  createdAt: string;
};

type Team = { id: string; name: string; photoUrl?: string | null; userIds: string[] };

export function TeamClient({ catalogSlot }: { catalogSlot?: React.ReactNode }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [maxUsers, setMaxUsers] = useState<number | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [newTeam, setNewTeam] = useState("");
  const [sign, setSign] = useState(true);
  const [signAi, setSignAi] = useState(true);
  const [pros, setPros] = useState<ProProfile[]>([]);
  // Un solo panel abierto por vez: Perfil, Agenda e Historial son cosas distintas y no se amontonan.
  const [panel, setPanel] = useState<{ userId: string; kind: "perfil" | "agenda" | "historial" } | null>(null);
  const isOpen = (userId: string, kind: "perfil" | "agenda" | "historial") =>
    panel?.userId === userId && panel.kind === kind;
  const togglePanel = (userId: string, kind: "perfil" | "agenda" | "historial") =>
    setPanel(isOpen(userId, kind) ? null : { userId, kind });
  const [profiles, setProfiles] = useState<MemberProfileDto[]>([]);
  const [proConfig, setProConfig] = useState<ProProfileConfig>({});
  const [catalog, setCatalog] = useState<{ id: string; name: string }[]>([]);
  const [roles, setRoles] = useState<{ id: string; key: string; name: string }[]>([]);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<string>("member");

  const refetch = useCallback(async () => {
    // Lo que cambie aquí (roles, fotos, equipos) no debe verse viejo en otras pantallas.
    invalidateCache("/api/settings/team");
    const res = await fetch("/api/settings/team").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as {
      members: Member[];
      me?: string;
      signHumanMessages?: boolean;
      signAiMessages?: boolean;
      maxUsers?: number | null;
    };
    setMembers(data.members);
    setMaxUsers(typeof data.maxUsers === "number" ? data.maxUsers : null);
    const p = await fetch("/api/calendar/professionals")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    setPros(p?.professionals ?? []);
    setSign(data.signHumanMessages ?? true);
    setSignAi(data.signAiMessages ?? true);
    setMeId(data.me ?? null);
    setMyRole(data.members.find((m) => m.userId === data.me)?.role ?? "member");
    const rl = await fetch("/api/settings/roles").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (rl) setRoles(rl.roles);
    const pf = await fetch("/api/team/profiles").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (pf) {
      setProfiles(pf.profiles);
      setProConfig(pf.config ?? {});
      setCatalog(pf.catalog ?? []);
    }
    const t = await fetch("/api/settings/teams").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (t) setTeams(t.teams);
  }, []);

  async function patchOrg(patch: {
    signHumanMessages?: boolean;
    signAiMessages?: boolean;
  }) {
    await fetch("/api/settings/team", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
  }

  async function assignRole(memberId: string, roleId: string) {
    setRoleError(null);
    const res = await fetch("/api/settings/roles/assign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId, roleId }),
    }).catch(() => null);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      setRoleError(b?.error?.message ?? "No se pudo cambiar el rol");
    }
    void refetch();
  }

  async function addTeam() {
    if (!newTeam.trim()) return;
    await fetch("/api/settings/teams", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: newTeam }),
    }).catch(() => null);
    setNewTeam("");
    void refetch();
  }

  async function setTeamMembers(teamId: string, userIds: string[]) {
    setTeams((prev) => prev.map((t) => (t.id === teamId ? { ...t, userIds } : t)));
    await fetch(`/api/settings/teams/${teamId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userIds }),
    }).catch(() => null);
  }

  async function removeTeam(team: Team) {
    if (!await confirmDialog(`¿Eliminar el equipo ${team.name}? Sus conversaciones quedan sin equipo.`)) return;
    await fetch(`/api/settings/teams/${team.id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return (
    <div className="space-y-6">
      <CollapsibleCard
        title="Equipos (áreas)"
      >
          {teams.map((t) => (
            <div key={t.id} className="rounded-md border p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <ContactAvatar name={t.name} seed={t.id} photoUrl={t.photoUrl} size="lg" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{t.name}</p>
                    <MemberPhotoButton userId={t.id} url={`/api/settings/teams/${t.id}/photo`} hasPhoto={Boolean(t.photoUrl)} subject={`el equipo ${t.name}`} onChanged={() => void refetch()} />
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => void removeTeam(t)}>
                  Eliminar
                </Button>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
                {members.map((m) => (
                  <label key={m.userId} className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-border-strong"
                      checked={t.userIds.includes(m.userId)}
                      onChange={(e) =>
                        void setTeamMembers(
                          t.id,
                          e.target.checked
                            ? [...t.userIds, m.userId]
                            : t.userIds.filter((u) => u !== m.userId)
                        )
                      }
                    />
                    {m.name}
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="flex gap-2">
            <Input
              value={newTeam}
              onChange={(e) => setNewTeam(e.target.value)}
              placeholder="Nombre del equipo, p. ej. Ventas"
            />
            <Button variant="outline" disabled={!newTeam.trim()} onClick={() => void addTeam()}>
              Crear equipo
            </Button>
          </div>
      </CollapsibleCard>

      <CollapsibleCard
        title="Firma de los mensajes"
      >
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border-strong"
                checked={sign}
                onChange={(e) => {
                  setSign(e.target.checked);
                  void patchOrg({ signHumanMessages: e.target.checked });
                }}
              />
              Firmar con el nombre del agente humano (texto y pie de foto/documento)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border-strong"
                checked={signAi}
                onChange={(e) => {
                  setSignAi(e.target.checked);
                  void patchOrg({ signAiMessages: e.target.checked });
                }}
              />
              Firmar también las respuestas de la IA con el nombre de tu agente de IA
            </label>
          </div>
      </CollapsibleCard>

      {catalogSlot}

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Miembros ·{" "}
          {maxUsers === null ? `${members.length} · sin límite` : `${members.length} de ${maxUsers}`}
        </p>
        {roleError && (
          <p role="alert" className="text-sm text-destructive">
            {roleError}
          </p>
        )}
        {members.map((m) => {
          const pro = pros.find((p) => p.userId === m.userId);
          return (
          <div key={m.id} className="rounded-lg border bg-card px-4 py-3">
          <div className="flex items-center gap-3">
            <ContactAvatar name={m.name} seed={m.userId} photoUrl={m.photoUrl ?? pro?.photoUrl} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{m.name}</p>
              <p className="text-xs text-muted-foreground">
                {m.email}
                {pro?.specialty ? ` · ${pro.specialty}` : ""}
              </p>
            </div>
            {(m.userId === meId || myRole === "owner" || myRole === "admin") && (
              <button
                type="button"
                className="text-xs text-brand-text hover:underline"
                onClick={() => togglePanel(m.userId, "perfil")}
              >
                {isOpen(m.userId, "perfil") ? "Cerrar perfil" : m.userId === meId ? "Mi perfil" : "Perfil"}
              </button>
            )}
            {pro?.userId && (
              <button
                type="button"
                className="text-xs text-brand-text hover:underline"
                onClick={() => togglePanel(m.userId, "agenda")}
              >
                {isOpen(m.userId, "agenda") ? "Cerrar agenda" : "Agenda"}
              </button>
            )}
            {(m.userId === meId || myRole === "owner" || myRole === "admin") && (
              <button
                type="button"
                className="text-xs text-brand-text hover:underline"
                onClick={() => togglePanel(m.userId, "historial")}
              >
                {isOpen(m.userId, "historial") ? "Cerrar historial" : "Historial"}
              </button>
            )}
            {(myRole === "owner" || myRole === "admin") && m.role !== "owner" && m.userId !== meId && roles.length > 0 && !(myRole === "admin" && m.role === "admin") ? (
              <select
                aria-label={`Rol de ${m.name}`}
                className="h-8 rounded-md border border-border-strong bg-background px-2 text-sm"
                value={m.roleId ?? ""}
                onChange={(e) => void assignRole(m.id, e.target.value)}
              >
                {roles
                  .filter((r) => r.key !== "owner" && !(r.key === "admin" && myRole !== "owner"))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            ) : (
              <Badge variant={m.role === "owner" ? "default" : "secondary"}>
                {m.roleName ?? ROLE_LABEL[m.role] ?? m.role}
              </Badge>
            )}
          </div>
          {isOpen(m.userId, "perfil") &&
            (() => {
              const full = profiles.find((x) => x.userId === m.userId);
              return full ? (
                <ProfileEditor
                  key={`${full.id}-${full.photoUrl ? 1 : 0}`}
                  profile={full}
                  config={proConfig}
                  catalog={catalog}
                  canEdit={m.userId === meId || myRole === "owner" || myRole === "admin"}
                  canRemovePhoto={m.role !== "owner"}
                  onSaved={() => void refetch()}
                />
              ) : null;
            })()}
          {isOpen(m.userId, "historial") && (
            <div className="border-t p-3">
              <MemberHistoryPanel userId={m.userId} />
            </div>
          )}
          {isOpen(m.userId, "agenda") && pro?.userId && (
            <div className="border-t p-3">
              <ProAgendaPanel userId={pro.userId} onChanged={() => void refetch()} />
            </div>
          )}
          </div>
          );
        })}
      </div>
    </div>
  );
}

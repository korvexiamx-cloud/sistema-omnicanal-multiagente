"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Lock, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type CapabilityDef, type PageDef } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Role = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  builtin: boolean;
  locked: boolean;
  capabilities: string[];
  pages: string[];
  memberCount: number;
};

type Payload = {
  roles: Role[];
  capabilities: CapabilityDef[];
  pages: PageDef[];
  sections: { id: string; label: string }[];
};

/** Interruptor accesible (checkbox con aspecto de switch). */
function Switch({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className={cn("flex cursor-pointer items-center gap-2 text-sm", disabled && "cursor-not-allowed opacity-60")}>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        className="h-4 w-4"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/**
 * Equipo → Roles y permisos (solo propietario y administrador). Dos bloques por
 * rol: «Puede hacer» (acciones, que el servidor exige) y «Páginas visibles»
 * (lo oculto no aparece en el menú ni abre por URL). Ver una página y hacer una
 * acción son permisos distintos.
 */
export function RolesClient() {
  const [data, setData] = useState<Payload | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Role | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");
  // El detalle del rol llega contraído: se abre al elegir un rol (y se cierra tocando de nuevo el mismo).
  const [open, setOpen] = useState(false);

  const load = useCallback(async (keep?: string) => {
    const res = await fetch("/api/settings/roles").catch(() => null);
    if (!res?.ok) return setMsg("No se pudieron cargar los roles");
    const d = (await res.json()) as Payload;
    setData(d);
    const id = keep ?? d.roles[0]?.id ?? null;
    setActiveId(id);
    setDraft(d.roles.find((r) => r.id === id) ?? null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) return <p className="text-sm text-muted-foreground">{msg ?? "Cargando…"}</p>;
  const role = data.roles.find((r) => r.id === activeId) ?? null;
  const dirty = Boolean(role && draft && (JSON.stringify([role.name, role.description, [...role.capabilities].sort(), [...role.pages].sort()]) !== JSON.stringify([draft.name, draft.description, [...draft.capabilities].sort(), [...draft.pages].sort()])));

  async function select(id: string) {
    if (id === activeId) return setOpen((o) => !o);
    if (dirty && !await confirmDialog("Tienes cambios sin guardar en este rol. ¿Descartarlos?")) return;
    setActiveId(id);
    setDraft(data!.roles.find((r) => r.id === id) ?? null);
    setMsg(null);
    setOpen(true);
  }

  async function save() {
    if (!draft || !role) return;
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/api/settings/roles/${role.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: draft.name, description: draft.description, capabilities: draft.capabilities, pages: draft.pages }),
    }).catch(() => null);
    setSaving(false);
    const b = await res?.json().catch(() => null);
    if (!res?.ok) return setMsg(b?.error?.message ?? "No se pudo guardar");
    setMsg("Guardado. Los cambios aplican de inmediato a quienes tienen este rol.");
    await load(role.id);
  }

  async function create(duplicateOf?: string) {
    const name = duplicateOf ? undefined : newName.trim();
    if (!duplicateOf && !name) return;
    const res = await fetch("/api/settings/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(duplicateOf ? { name: "copia", duplicateOf } : { name, capabilities: [], pages: ["profile", "team-chat"] }),
    }).catch(() => null);
    const b = await res?.json().catch(() => null);
    if (!res?.ok) return setMsg(b?.error?.message ?? "No se pudo crear el rol");
    setNewName("");
    setOpen(true);
    await load(b.role.id);
  }

  async function remove() {
    if (!role || role.builtin) return;
    if (!await confirmDialog(`¿Eliminar el rol «${role.name}»?`)) return;
    const res = await fetch(`/api/settings/roles/${role.id}`, { method: "DELETE" }).catch(() => null);
    const b = await res?.json().catch(() => null);
    if (!res?.ok) return setMsg(b?.error?.message ?? "No se pudo eliminar");
    await load();
  }

  const toggle = (key: "capabilities" | "pages", id: string, on: boolean) =>
    setDraft((d) => (d ? { ...d, [key]: on ? [...new Set([...d[key], id])] : d[key].filter((x) => x !== id) } : d));

  const capLabel = (id: string) => data.capabilities.find((c) => c.id === id)?.label ?? id;
  const locked = Boolean(draft?.locked);

  return (
    <CollapsibleCard
      title="Roles y permisos"
    >
      <div role="tablist" aria-label="Roles" className="flex flex-wrap gap-1.5">
        {data.roles.map((r) => (
          <button
            key={r.id}
            role="tab"
            aria-selected={r.id === activeId && open}
            aria-expanded={r.id === activeId ? open : undefined}
            type="button"
            onClick={() => select(r.id)}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm",
              r.id === activeId && open ? "border-brand bg-brand-tint font-semibold text-brand-text" : "hover:bg-accent"
            )}
          >
            {r.locked && <Lock className="h-3 w-3" />}
            {r.name}
            <span className="text-xs text-muted-foreground">{r.memberCount}</span>
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input aria-label="Nombre del nuevo rol" placeholder="Nuevo rol, p. ej. Recepción" maxLength={40} value={newName} onChange={(e) => setNewName(e.target.value)} className="max-w-xs" />
        <Button variant="outline" size="sm" disabled={!newName.trim()} onClick={() => void create()}>
          <Plus className="h-4 w-4" />
          Crear rol
        </Button>
      </div>

      {!open && <p className="text-sm text-text-3">Elige un rol para ver y editar sus permisos.</p>}

      {open && role && draft && (
        <div className="space-y-5 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="space-y-1">
                <Label htmlFor="role-name">Nombre del rol</Label>
                <Input id="role-name" maxLength={40} disabled={locked} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="max-w-xs" />
              </div>
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Resumen de lo que puede hacer">
                {draft.capabilities.length === 0 ? (
                  <Badge variant="secondary">Solo consulta</Badge>
                ) : (
                  draft.capabilities.map((c) => (
                    <Badge key={c} variant="secondary">
                      {capLabel(c)}
                    </Badge>
                  ))
                )}
              </div>
              {locked && (
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Lock className="h-3 w-3" /> Este rol tiene todo y no se edita ni se quita.
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => void create(role.id)}>
                <Copy className="h-4 w-4" />
                Duplicar
              </Button>
              {!role.builtin && (
                <Button variant="outline" size="sm" onClick={() => void remove()}>
                  <Trash2 className="h-4 w-4" />
                  Eliminar
                </Button>
              )}
            </div>
          </div>

          <section aria-label="Puede hacer" className="space-y-2">
            <h4 className="text-sm font-semibold uppercase">Puede hacer</h4>
            <div className="grid gap-2 sm:grid-cols-2">
              {data.capabilities.map((c) => (
                <div key={c.id}>
                  <Switch label={c.label} disabled={locked} checked={draft.capabilities.includes(c.id)} onChange={(v) => toggle("capabilities", c.id, v)} />
                </div>
              ))}
            </div>
          </section>

          <section aria-label="Páginas visibles" className="space-y-3">
            <h4 className="text-sm font-semibold uppercase">Páginas visibles</h4>
            {data.sections.map((sec) => {
              const pages = data.pages.filter((p) => p.section === sec.id);
              if (pages.length === 0) return null;
              return (
                <div key={sec.id} className="space-y-1.5">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{sec.label}</p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {pages.map((p) => (
                      <Switch
                        key={p.id}
                        label={p.reserved ? `${p.label} (solo propietario y administrador)` : p.label}
                        disabled={locked || Boolean(p.reserved)}
                        checked={locked || p.reserved ? Boolean(p.reserved) || locked : draft.pages.includes(p.id)}
                        onChange={(v) => toggle("pages", p.id, v)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </section>

          {!locked && (
            <div className="flex items-center gap-3">
              <Button size="sm" disabled={saving || !dirty} onClick={() => void save()}>
                {saving ? "Guardando…" : "Guardar rol"}
              </Button>
              {msg && (
                <span role="status" className="text-xs text-muted-foreground">
                  {msg}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {(!role || locked) && msg && (
        <p role="status" className="text-xs text-muted-foreground">
          {msg}
        </p>
      )}
    </CollapsibleCard>
  );
}

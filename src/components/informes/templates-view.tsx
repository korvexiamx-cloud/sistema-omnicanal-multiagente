"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FIELD_TYPES, FIELD_TYPE_LABEL, MAX_FIELDS, newFieldId, type FieldDef, type FieldType } from "@/lib/report-forms";
import { api } from "@/components/informes/api";
import type { TemplateDto } from "@/server/reports/forms";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/** Lista de formatos y su diseñador (quienes tienen «Crear formatos de informes»). */
export function TemplatesView({ templates, onChanged }: { templates: TemplateDto[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<TemplateDto | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (editing) {
    return (
      <TemplateEditor
        template={editing === "new" ? null : editing}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          onChanged();
        }}
      />
    );
  }

  async function addStarters() {
    setBusy(true);
    setError(null);
    const r = await api<{ created: TemplateDto[] }>("/api/informes/templates/starter", { method: "POST" });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    if (r.data.created.length === 0) setError("Ya tienes todos los formatos sugeridos.");
    onChanged();
  }

  async function remove(t: TemplateDto) {
    if (!await confirmDialog(`¿Borrar el formato «${t.name}»? Los informes ya llenados se conservan tal como están.`)) return;
    const r = await api<{ deleted: boolean }>(`/api/informes/templates/${t.id}`, { method: "DELETE" });
    if (!r.ok) return setError(r.message);
    onChanged();
  }

  async function toggle(t: TemplateDto) {
    const r = await api<{ template: TemplateDto }>(`/api/informes/templates/${t.id}`, { method: "PATCH", json: { active: !t.active } });
    if (!r.ok) return setError(r.message);
    onChanged();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="max-w-xl text-sm text-text-2">
          Un formato es la lista de campos que tu equipo llena para cada informe o expediente. Al cambiarlo, los informes ya hechos no se modifican.
        </p>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void addStarters()}>
            Agregar formatos sugeridos
          </Button>
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Nuevo formato
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}

      {templates.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-text-3">
          Aún no tienes formatos. Crea uno o agrega los sugeridos para empezar.
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {templates.map((t) => (
            <li key={t.id} className={`space-y-2 rounded-xl border bg-card p-4 ${t.active ? "" : "opacity-60"}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{t.name}</p>
                  {t.description && <p className="text-xs text-text-3">{t.description}</p>}
                </div>
                {!t.active && <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-text-3 uppercase">Desactivado</span>}
              </div>
              <p className="text-xs text-text-2">{t.fields.filter((f) => f.type !== "heading").length} campos</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(t)}>
                  Editar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void toggle(t)}>
                  {t.active ? "Desactivar" : "Activar"}
                </Button>
                <Button size="sm" variant="ghost" aria-label="Borrar formato" onClick={() => void remove(t)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TemplateEditor({
  template,
  onCancel,
  onSaved,
}: {
  template: TemplateDto | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [fields, setFields] = useState<FieldDef[]>(
    template?.fields ?? [{ id: newFieldId(), type: "text", label: "", required: false }]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (i: number, patch: Partial<FieldDef>) => setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, d: -1 | 1) =>
    setFields((fs) => {
      const j = i + d;
      if (j < 0 || j >= fs.length) return fs;
      const next = [...fs];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  async function save() {
    setError(null);
    const cleaned = fields.map((f) => {
      const base: FieldDef = { id: f.id, type: f.type, label: f.label.trim() };
      if (f.type !== "heading" && f.required) base.required = true;
      if (f.type === "select") base.options = (f.options ?? []).map((o) => o.trim()).filter(Boolean);
      if (f.help?.trim()) base.help = f.help.trim();
      return base;
    });
    if (!name.trim()) return setError("Ponle nombre al formato");
    if (cleaned.some((f) => !f.label)) return setError("Todos los campos necesitan un nombre");
    setSaving(true);
    const body = { name: name.trim(), description: description.trim() || null, fields: cleaned };
    const r = template
      ? await api(`/api/informes/templates/${template.id}`, { method: "PATCH", json: body })
      : await api("/api/informes/templates", { method: "POST", json: body });
    setSaving(false);
    if (!r.ok) return setError(r.message);
    onSaved();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          ← Formatos
        </Button>
        <h2 className="text-lg font-bold tracking-tight">{template ? "Editar formato" : "Nuevo formato"}</h2>
      </div>

      <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
        <label className="block space-y-1.5 text-sm font-medium">
          Nombre del formato
          <Input value={name} maxLength={80} placeholder="Ej.: Informe de servicio" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block space-y-1.5 text-sm font-medium">
          Descripción (opcional)
          <Textarea rows={2} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
        </label>
      </div>

      <div className="space-y-3">
        {fields.map((f, i) => (
          <div key={f.id} className="space-y-2 rounded-xl border bg-card p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Select className="w-44" value={f.type} onChange={(e) => update(i, { type: e.target.value as FieldType })}>
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {FIELD_TYPE_LABEL[t]}
                  </option>
                ))}
              </Select>
              <Input
                className="min-w-[12rem] flex-1"
                value={f.label}
                maxLength={120}
                placeholder={f.type === "heading" ? "Título de la sección" : "Nombre del campo"}
                onChange={(e) => update(i, { label: e.target.value })}
              />
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="icon" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Bajar" disabled={i === fields.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Quitar campo"
                  disabled={fields.length === 1}
                  onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            {f.type !== "heading" && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" className="h-4 w-4" checked={f.required === true} onChange={(e) => update(i, { required: e.target.checked })} />
                  Obligatorio para finalizar
                </label>
                <Input
                  className="h-8 min-w-[12rem] flex-1 text-xs"
                  value={f.help ?? ""}
                  maxLength={200}
                  placeholder="Ayuda para quien lo llena (opcional)"
                  onChange={(e) => update(i, { help: e.target.value })}
                />
              </div>
            )}
            {f.type === "select" && (
              <label className="block space-y-1 text-xs font-medium">
                Opciones (una por renglón, mínimo 2)
                <Textarea
                  rows={3}
                  value={(f.options ?? []).join("\n")}
                  onChange={(e) => update(i, { options: e.target.value.split("\n") })}
                />
              </label>
            )}
          </div>
        ))}
        <Button
          variant="outline"
          disabled={fields.length >= MAX_FIELDS}
          onClick={() => setFields((fs) => [...fs, { id: newFieldId(), type: "text", label: "", required: false }])}
        >
          <Plus className="h-4 w-4" /> Agregar campo
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button disabled={saving} onClick={() => void save()}>
          {saving ? "Guardando…" : "Guardar formato"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

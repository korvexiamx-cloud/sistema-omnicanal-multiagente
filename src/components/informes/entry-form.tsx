"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ENTRY_STATUS_LABEL, type EntryValues, type FieldDef } from "@/lib/report-forms";
import { api } from "@/components/informes/api";
import { Odontogram } from "@/components/informes/odontogram";
import type { EntryContact, EntryDto, TemplateDto } from "@/server/reports/forms";

type Props =
  | { mode: "new"; template: TemplateDto; onBack: () => void; onSaved: () => void }
  | { mode: "edit"; entryId: string; onBack: () => void; onSaved: () => void };

/** Llenar (o ver/editar) un informe. Los campos salen de la copia que guardó el informe al nacer. */
export function EntryForm(props: Props) {
  const [entry, setEntry] = useState<EntryDto | null>(null);
  const [fields, setFields] = useState<FieldDef[]>(props.mode === "new" ? props.template.fields : []);
  const [values, setValues] = useState<EntryValues>({});
  const [title, setTitle] = useState("");
  const [contact, setContact] = useState<EntryContact | null>(null);
  const [canEdit, setCanEdit] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; details: string[] } | null>(null);
  const [saved, setSaved] = useState(false);
  const entryId = props.mode === "edit" ? props.entryId : null;

  useEffect(() => {
    if (!entryId) return;
    let alive = true;
    void api<{ entry: EntryDto; canEdit: boolean }>(`/api/informes/entries/${entryId}`).then((r) => {
      if (!alive) return;
      if (!r.ok) return setError({ message: r.message, details: [] });
      setEntry(r.data.entry);
      setFields(r.data.entry.fields);
      setValues(r.data.entry.values);
      setTitle(r.data.entry.title ?? "");
      setContact(r.data.entry.contact);
      setCanEdit(r.data.canEdit);
    });
    return () => {
      alive = false;
    };
  }, [entryId]);

  const setValue = (id: string, v: EntryValues[string]) => {
    setValues((prev) => ({ ...prev, [id]: v }));
    setSaved(false);
  };

  async function save(finalize: boolean) {
    setSaving(true);
    setError(null);
    setSaved(false);
    const status = finalize ? "final" : entry?.status ?? "borrador";
    const r =
      props.mode === "new" && !entry
        ? await api<{ entry: EntryDto }>("/api/informes/entries", {
            method: "POST",
            json: { templateId: props.template.id, title: title || null, contactId: contact?.id ?? null, values, status },
          })
        : await api<{ entry: EntryDto }>(`/api/informes/entries/${entry?.id ?? entryId}`, {
            method: "PATCH",
            json: { title: title || null, contactId: contact?.id ?? null, values, status },
          });
    setSaving(false);
    if (!r.ok) return setError({ message: r.message, details: r.details });
    setEntry(r.data.entry);
    setValues(r.data.entry.values);
    setSaved(true);
    props.onSaved();
  }

  const readOnly = !canEdit;
  const heading = entry ? `${entry.folio} · ${entry.templateName}` : props.mode === "new" ? props.template.name : "Informe";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={props.onBack}>
          ← Informes
        </Button>
        <h2 className="text-lg font-bold tracking-tight">{heading}</h2>
        {entry && (
          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-text-2">
            {ENTRY_STATUS_LABEL[entry.status]}
          </span>
        )}
        {entry && (
          <a
            href={`/api/informes/entries/${entry.id}/pdf`}
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full border border-border-strong px-3 text-xs font-semibold hover:border-foreground"
          >
            <Download className="h-3.5 w-3.5" /> Descargar PDF
          </a>
        )}
      </div>

      {readOnly && (
        <p className="rounded-md border bg-subtle px-3 py-2 text-sm text-text-2">
          Solo quien elaboró este informe (o quien administra los formatos) puede editarlo.
        </p>
      )}

      <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <label className="space-y-1.5 text-sm font-medium">
            Título (opcional)
            <Input value={title} disabled={readOnly} maxLength={160} placeholder="Ej.: Revisión de octubre" onChange={(e) => (setTitle(e.target.value), setSaved(false))} />
          </label>
          <ContactPicker value={contact} disabled={readOnly} onChange={(c) => (setContact(c), setSaved(false))} />
        </div>

        {/* En pantallas anchas los campos se acomodan en columnas; títulos, textos largos y odontograma ocupan toda la fila. */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {fields.map((f) => (
            <div key={f.id} className={f.type === "heading" || f.type === "longtext" || f.type === "odontogram" ? "col-span-full" : undefined}>
              <FieldInput field={f} value={values[f.id]} disabled={readOnly} onChange={(v) => setValue(f.id, v)} />
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-danger-soft bg-danger-tint px-3 py-2 text-sm text-danger-text">
          <p className="font-semibold">{error.message}</p>
          {error.details.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {error.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" disabled={saving} onClick={() => void save(false)}>
            {saving ? "Guardando…" : entry ? "Guardar cambios" : "Guardar borrador"}
          </Button>
          <Button disabled={saving} onClick={() => void save(true)}>
            Guardar y finalizar
          </Button>
          {saved && <span className="text-sm text-brand-text">Guardado</span>}
        </div>
      )}
    </div>
  );
}

function FieldInput({
  field: f,
  value,
  disabled,
  onChange,
}: {
  field: FieldDef;
  value: EntryValues[string] | undefined;
  disabled: boolean;
  onChange: (v: EntryValues[string]) => void;
}) {
  if (f.type === "heading") {
    return <h3 className="border-b pb-1 pt-2 text-sm font-bold uppercase tracking-wide text-brand-text">{f.label}</h3>;
  }
  const label = (
    <span>
      {f.label}
      {f.required && <span className="text-destructive"> *</span>}
    </span>
  );
  const help = f.help ? <span className="block text-xs font-normal text-text-3">{f.help}</span> : null;

  if (f.type === "odontogram") {
    return (
      <div className="space-y-1.5 text-sm font-medium">
        {label}
        {help}
        <Odontogram value={typeof value === "string" ? value : null} disabled={disabled} onChange={(v) => onChange(v)} />
      </div>
    );
  }

  if (f.type === "checkbox") {
    return (
      <label className="flex items-start gap-2 text-sm font-medium">
        <input type="checkbox" className="mt-0.5 h-4 w-4" disabled={disabled} checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        <span>
          {label}
          {help}
        </span>
      </label>
    );
  }
  return (
    <label className="block space-y-1.5 text-sm font-medium">
      {label}
      {help}
      {f.type === "longtext" ? (
        <Textarea rows={4} disabled={disabled} value={(value as string) ?? ""} maxLength={5000} onChange={(e) => onChange(e.target.value)} />
      ) : f.type === "select" ? (
        <Select disabled={disabled} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Elegir…</option>
          {(f.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
          step={f.type === "number" ? "any" : undefined}
          disabled={disabled}
          value={value === null || value === undefined ? "" : String(value)}
          maxLength={f.type === "text" ? 300 : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

function ContactPicker({
  value,
  disabled,
  onChange,
}: {
  value: EntryContact | null;
  disabled: boolean;
  onChange: (c: EntryContact | null) => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<EntryContact[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = setTimeout(() => {
      void api<{ contacts: EntryContact[] }>(`/api/informes/contacts?q=${encodeURIComponent(q.trim())}`).then((r) => {
        if (r.ok) setResults(r.data.contacts);
      });
    }, 250);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q]);

  return (
    <div className="relative space-y-1.5 text-sm font-medium">
      <span>Cliente / contacto (opcional)</span>
      {value ? (
        <div className="flex h-9 items-center justify-between rounded-md border border-input bg-background px-3">
          <span className="truncate">
            {value.name}
            {value.phone ? <span className="ml-2 text-xs font-normal text-text-3">{value.phone}</span> : null}
          </span>
          {!disabled && (
            <button type="button" aria-label="Quitar contacto" className="text-text-3 hover:text-foreground" onClick={() => onChange(null)}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-text-3" />
            <Input className="pl-8" disabled={disabled} placeholder="Buscar por nombre o teléfono…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {results.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-md border bg-card shadow-lg">
              {results.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      onChange(c);
                      setQ("");
                      setResults([]);
                    }}
                  >
                    {c.name}
                    {c.phone ? <span className="ml-2 text-xs text-text-3">{c.phone}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  fieldType,
  isLegacyValue,
  isWideField,
  formatAttr,
  parseAttr,
  parseNum,
  serializeAttr,
  unitFor,
  unitsOf,
  validateAttr,
  type AttrParts,
  type Parsed,
} from "@/lib/catalog-attr";
import type { CatalogField } from "@/lib/catalog-kinds";
import { CURRENCIES } from "@/lib/money";
import { PLACE_SUGGESTIONS } from "@/lib/place-suggestions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const selectClass =
  "flex h-9 items-center rounded-md border border-input bg-background px-2 text-sm shadow-sm transition-[border-color,box-shadow] focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";
const chipClass =
  "inline-flex items-center gap-1 rounded-full border border-input bg-background px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";
const unitBox = "inline-flex h-9 shrink-0 items-center rounded-md border border-input bg-subtle px-2.5 text-sm text-text-2";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

const partsOf = (p: Parsed): AttrParts => (p.state === "ok" ? p.parts : {});

/** Datalist único de lugares (países y ciudades frecuentes); sin servicios externos. */
function PlaceDatalist() {
  return (
    <datalist id="catalog-place-suggestions">
      {PLACE_SUGGESTIONS.map((p) => (
        <option key={p} value={p} />
      ))}
    </datalist>
  );
}

export type CatalogAttributeFieldProps = {
  field: CatalogField;
  /** Valor guardado (canónico o texto libre antiguo). */
  value: string;
  onChange: (value: string) => void;
  /** Prefijo para los `id` (varios artículos en pantalla). */
  idPrefix: string;
  /** Los demás campos del formulario (para que «fin» no anteceda a «inicio»). */
  siblings?: Record<string, string>;
  /** Moneda del artículo (para un monto sin moneda). */
  defaultCurrency?: string;
};

/**
 * UN solo campo tipado del Catálogo: pinta el control según `field.type` (calendario, hora, número con unidad, monto
 * con moneda, duración, lista, interruptor Sí/No…) y entrega siempre el valor canónico (`lib/catalog-attr.ts`).
 * Un artículo guardado con texto libre que no encaja se muestra como «Valor anterior» sin borrarse.
 */
export function CatalogAttributeField({ field, value, onChange, idPrefix, siblings, defaultCurrency }: CatalogAttributeFieldProps) {
  const uid = useId();
  const id = `${idPrefix}-${field.key}`;
  const errId = `${uid}-err`;
  const type = fieldType(field);
  const ctx = useMemo(() => ({ defaultCurrency }), [defaultCurrency]);
  const parsed = useMemo(() => parseAttr(field, value, ctx), [field, value, ctx]);
  // El texto libre que ya traía el artículo al abrir: se enseña como «Valor anterior» y no se pierde.
  const legacyRef = useRef<string | null>(parsed.state === "legacy" ? value : null);
  const legacy = legacyRef.current;

  const [parts, setParts] = useState<AttrParts>(() => partsOf(parsed));
  useEffect(() => {
    // Cambio de fuera (otro artículo, formulario limpio): se vuelve a leer. Lo que se teclea aquí ya coincide.
    if (serializeAttr(field, parts, ctx) !== value) setParts(partsOf(parseAttr(field, value, ctx)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  function emit(next: AttrParts) {
    setParts(next);
    onChange(serializeAttr(field, next, ctx));
  }
  const patch = (p: Partial<AttrParts>) => emit({ ...parts, ...p });

  const units = unitsOf(field);
  const wide = isWideField(field);
  const afterValue = field.after ? siblings?.[field.after] : undefined;
  const afterMin = afterValue && (type === "date" || type === "datetime" || type === "time") && isLegacyValue({ ...field, type }, afterValue) === false ? afterValue : undefined;

  // Errores en línea: lo que se escribió y no sirve (el valor anterior sin tocar no cuenta como error).
  let error: string | null = null;
  const typed = type === "number" || type === "integer" || type === "percent" || type === "year" || type === "duration" || type === "money" || type === "dimensions";
  if (typed && (parts.a ?? "").trim() && parseNum(parts.a!) === null) error = `«${field.label}» debe ser un número.`;
  else if (typed && field.range && (parts.b ?? "").trim() && parseNum(parts.b!) === null) error = `«${field.label}» debe ser un número.`;
  else if (value && value !== legacy) error = validateAttr(field, value, ctx);
  if (!error && afterMin && value && value < afterMin) error = `«${field.label}» no puede ser anterior a la fecha de inicio.`;

  const invalid = error !== null;
  const describedBy = error ? errId : undefined;
  const common = { "aria-invalid": invalid || undefined, "aria-describedby": describedBy } as const;

  const unitControl = (current: string | undefined, onUnit: (u: string) => void, label: string, n: number) => {
    if (units.length === 0) return null;
    if (units.length === 1) return <span className={unitBox}>{unitFor(units[0]!, n)}</span>;
    return (
      <select aria-label={`Unidad de ${label}`} className={cn(selectClass, "shrink-0")} value={current || units[0]} onChange={(e) => onUnit(e.target.value)}>
        {units.map((u) => (
          <option key={u} value={u}>
            {unitFor(u, n)}
          </option>
        ))}
      </select>
    );
  };

  const detailInput = field.detail ? (
    <Input
      aria-label={`Nota sobre ${field.label} (opcional)`}
      placeholder="Detalle (opcional)"
      maxLength={200}
      value={parts.detail ?? ""}
      onChange={(e) => patch({ detail: e.target.value })}
      className="mt-1.5"
    />
  ) : null;

  let control: React.ReactNode;
  switch (type) {
    case "longtext":
      control = (
        <Textarea id={id} rows={3} maxLength={2000} placeholder={field.placeholder} value={parts.text ?? ""} onChange={(e) => patch({ text: e.target.value })} {...common} />
      );
      break;

    case "date":
    case "datetime":
    case "time":
      control = (
        <Input
          id={id}
          type={type === "date" ? "date" : type === "datetime" ? "datetime-local" : "time"}
          min={afterMin}
          value={parts.text ?? ""}
          onChange={(e) => patch({ text: e.target.value })}
          {...common}
        />
      );
      break;

    case "timerange":
      control = (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={field.label}>
          <Input id={id} type="time" aria-label={`${field.label}: desde`} className="w-32" value={parts.from ?? ""} onChange={(e) => patch({ from: e.target.value })} />
          <span className="text-xs text-text-3">a</span>
          <Input type="time" aria-label={`${field.label}: hasta`} className="w-32" value={parts.to ?? ""} onChange={(e) => patch({ to: e.target.value })} />
        </div>
      );
      break;

    case "schedule":
      control = (
        <div className="space-y-2" role="group" aria-label={field.label}>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((d) => {
              const on = parts.days?.includes(d) ?? false;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => patch({ days: on ? (parts.days ?? []).filter((x) => x !== d) : [...(parts.days ?? []), d] })}
                  className={cn(chipClass, on && "border-brand bg-brand-soft font-medium text-foreground")}
                >
                  {d}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Input id={id} type="time" aria-label={`${field.label}: desde`} className="w-32" value={parts.from ?? ""} onChange={(e) => patch({ from: e.target.value })} />
            <span className="text-xs text-text-3">a</span>
            <Input type="time" aria-label={`${field.label}: hasta`} className="w-32" value={parts.to ?? ""} onChange={(e) => patch({ to: e.target.value })} />
          </div>
        </div>
      );
      break;

    case "boolean": {
      const opts: [string, boolean | null][] = [
        ["Sí", true],
        ["No", false],
        ["Sin indicar", null],
      ];
      const current = parts.bool === undefined ? null : parts.bool;
      control = (
        <div>
          <div role="radiogroup" aria-label={field.label} className="inline-flex overflow-hidden rounded-md border border-input">
            {opts.map(([text, v]) => (
              <button
                key={text}
                type="button"
                role="radio"
                aria-checked={current === v}
                onClick={() => emit({ ...parts, bool: v, detail: v === null ? "" : parts.detail })}
                className={cn(
                  "h-9 px-3 text-sm transition-colors focus-visible:relative focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft",
                  current === v ? "bg-brand-soft font-medium text-foreground" : "bg-background text-text-2 hover:bg-muted"
                )}
              >
                {text}
              </button>
            ))}
          </div>
          {current !== null && detailInput}
        </div>
      );
      break;
    }

    case "select":
      control = (
        <div>
          <select id={id} className={cn(selectClass, "w-full")} value={parts.text ?? ""} onChange={(e) => emit({ ...parts, text: e.target.value, detail: e.target.value ? parts.detail : "" })} {...common}>
            <option value="">— Elegir —</option>
            {field.options?.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          {parts.text && detailInput}
        </div>
      );
      break;

    case "multiselect":
      control = (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={field.label}>
          {field.options?.map((o) => {
            const on = parts.items?.includes(o) ?? false;
            return (
              <button
                key={o}
                type="button"
                aria-pressed={on}
                onClick={() => patch({ items: on ? (parts.items ?? []).filter((x) => x !== o) : [...(parts.items ?? []), o] })}
                className={cn(chipClass, on && "border-brand bg-brand-soft font-medium text-foreground")}
              >
                {o}
              </button>
            );
          })}
        </div>
      );
      break;

    case "chips":
      control = <ChipsInput id={id} field={field} items={parts.items ?? []} onItems={(items) => patch({ items })} />;
      break;

    case "dimensions":
      control = (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={field.label}>
          {(["a", "b", "c"] as const).map((k, i) => (
            <div key={k} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-xs text-text-3">×</span>}
              <Input
                id={i === 0 ? id : undefined}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                aria-label={`${field.label}: ${["largo", "ancho", "alto"][i]}`}
                placeholder={["Largo", "Ancho", "Alto"][i]}
                className="w-24"
                value={parts[k] ?? ""}
                onChange={(e) => patch({ [k]: e.target.value })}
              />
            </div>
          ))}
          {unitControl(parts.unit, (u) => patch({ unit: u }), field.label, 2)}
        </div>
      );
      break;

    case "money": {
      const cur = parts.currency || defaultCurrency || "MXN";
      control = (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              id={id}
              type="number"
              inputMode="decimal"
              min={field.min ?? 0}
              step={field.step ?? 0.01}
              placeholder={field.range ? "Desde" : "0.00"}
              aria-label={field.range ? `${field.label}: desde` : field.label}
              className="min-w-0 flex-1 basis-28"
              value={parts.a ?? ""}
              onChange={(e) => patch({ a: e.target.value, currency: cur })}
              {...common}
            />
            {field.range && (
              <>
                <span className="text-xs text-text-3">a</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={field.min ?? 0}
                  step={field.step ?? 0.01}
                  placeholder="Hasta"
                  aria-label={`${field.label}: hasta`}
                  className="min-w-0 flex-1 basis-28"
                  value={parts.b ?? ""}
                  onChange={(e) => patch({ b: e.target.value, currency: cur })}
                />
              </>
            )}
            <select aria-label={`Moneda de ${field.label}`} className={cn(selectClass, "w-[4.5rem] shrink-0")} value={cur} onChange={(e) => patch({ currency: e.target.value })}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          {(parts.a ?? "").trim() && detailInput}
        </div>
      );
      break;
    }

    case "number":
    case "integer":
    case "percent":
    case "year":
    case "duration": {
      const last = parseNum((field.range ? parts.b : "") || parts.a || "") ?? 2;
      control = (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              id={id}
              type="number"
              inputMode={type === "number" || type === "percent" ? "decimal" : "numeric"}
              min={field.min ?? (type === "year" ? 1900 : 0)}
              max={field.max}
              step={field.step ?? (type === "integer" || type === "year" || type === "duration" ? 1 : "any")}
              placeholder={field.range ? "Desde" : type === "year" ? "AAAA" : field.placeholder}
              aria-label={field.range ? `${field.label}: desde` : field.label}
              className="min-w-0 flex-1 basis-24"
              value={parts.a ?? ""}
              onChange={(e) => patch({ a: e.target.value, unit: parts.unit || units[0] })}
              {...common}
            />
            {field.range && (
              <>
                <span className="text-xs text-text-3">a</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={field.min ?? 0}
                  max={field.max}
                  step={field.step ?? (type === "year" || type === "duration" ? 1 : "any")}
                  placeholder="Hasta"
                  aria-label={`${field.label}: hasta`}
                  className="min-w-0 flex-1 basis-24"
                  value={parts.b ?? ""}
                  onChange={(e) => patch({ b: e.target.value, unit: parts.unit || units[0] })}
                />
              </>
            )}
            {type !== "year" && unitControl(parts.unit, (u) => patch({ unit: u }), field.label, last)}
          </div>
          {(parts.a ?? "").trim() && detailInput}
        </div>
      );
      break;
    }

    case "url":
    case "phone":
    case "email":
    case "place":
    case "text":
    default: {
      const listId = type === "place" ? "catalog-place-suggestions" : field.options?.length ? `${uid}-opts` : undefined;
      control = (
        <>
          <Input
            id={id}
            type={type === "url" ? "url" : type === "email" ? "email" : type === "phone" ? "tel" : "text"}
            inputMode={type === "phone" ? "tel" : undefined}
            list={listId}
            maxLength={type === "text" || type === "place" ? 200 : 2000}
            placeholder={type === "place" ? (field.placeholder ?? "Ciudad, país o zona") : type === "url" ? "https://…" : field.placeholder}
            value={parts.text ?? ""}
            onChange={(e) => patch({ text: e.target.value })}
            {...common}
          />
          {type === "place" && <PlaceDatalist />}
          {type !== "place" && field.options?.length ? (
            <datalist id={`${uid}-opts`}>
              {field.options.map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          ) : null}
        </>
      );
    }
  }

  const labelFor = ["timerange", "schedule", "boolean", "multiselect", "dimensions"].includes(type) ? undefined : id;
  return (
    <div className={cn("min-w-0 space-y-1.5", wide && "sm:col-span-2")} data-field-type={type}>
      <Label htmlFor={labelFor} id={`${id}-label`}>
        {field.label}
      </Label>
      {control}
      {error && (
        <p id={errId} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {legacy !== null && (
        <p className="text-xs text-text-3" data-legacy-value>
          Valor anterior: <span className="font-medium text-text-2">{legacy}</span>
          {value !== legacy && (
            <>
              {" · "}
              <button type="button" className="underline hover:text-foreground" onClick={() => onChange(legacy)}>
                Restaurar
              </button>
            </>
          )}
          {value === legacy && " · se conserva si no eliges uno nuevo"}
        </p>
      )}
    </div>
  );
}

function ChipsInput({ id, field, items, onItems }: { id: string; field: CatalogField; items: string[]; onItems: (items: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const listId = `${useId()}-chips`;
  function add(raw: string) {
    const parts = raw.split(/[;,\n]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return;
    const next = [...items];
    for (const p of parts) if (!next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
    onItems(next);
    setDraft("");
  }
  const suggestions = (field.options ?? []).filter((o) => !items.some((x) => x.toLowerCase() === o.toLowerCase()));
  return (
    <div className="space-y-1.5">
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${field.label}: elegidos`}>
          {items.map((it) => (
            <li key={it} className={cn(chipClass, "bg-subtle")}>
              {it}
              <button type="button" aria-label={`Quitar ${it}`} className="rounded-full text-text-3 hover:text-foreground" onClick={() => onItems(items.filter((x) => x !== it))}>
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Input
        id={id}
        list={suggestions.length ? listId : undefined}
        placeholder={items.length ? "Agregar otro y pulsa Enter" : (field.placeholder ?? "Escribe y pulsa Enter")}
        maxLength={80}
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          if (v.includes(";") || v.includes(",")) add(v);
          else setDraft(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && items.length) {
            onItems(items.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
      />
      {suggestions.length > 0 && (
        <>
          <datalist id={listId}>
            {suggestions.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
          <div className="flex flex-wrap gap-1">
            {suggestions.slice(0, 8).map((o) => (
              <button key={o} type="button" className="rounded-full border border-dashed border-input px-2 py-0.5 text-xs text-text-3 hover:border-brand hover:text-foreground" onClick={() => onItems([...items, o])}>
                + {o}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Texto de un valor guardado para mostrarlo en la lista del artículo (misma regla que la ficha y el agente). */
export function displayAttributeValue(field: CatalogField, value: string, defaultCurrency?: string): string {
  return formatAttr(field, value, { defaultCurrency });
}

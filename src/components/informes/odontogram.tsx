"use client";

import { useMemo, useState } from "react";
import {
  LOWER_TEETH,
  parseOdontogram,
  serializeOdontogram,
  summarizeOdontogram,
  TOOTH_STATES,
  TOOTH_STATE_COLOR,
  TOOTH_STATE_LABEL,
  UPPER_TEETH,
  type ToothMap,
  type ToothState,
} from "@/lib/odontogram";

/**
 * Odontograma para el informe de un paciente: se elige un estado (el «pincel») y se toca cada diente para marcarlo; tocar
 * otra vez un diente ya marcado con ese estado lo deja sano. Numeración FDI. El valor es un texto corto
 * (`serializeOdontogram`), así que se guarda igual que cualquier otro campo del informe.
 */
export function Odontogram({
  value,
  disabled,
  onChange,
}: {
  value: string | null | undefined;
  disabled?: boolean;
  onChange: (v: string | null) => void;
}) {
  const map = useMemo(() => parseOdontogram(value), [value]);
  const [brush, setBrush] = useState<ToothState>("caries");

  function toggle(tooth: number) {
    if (disabled) return;
    const next: ToothMap = { ...map };
    if (next[tooth] === brush) delete next[tooth];
    else next[tooth] = brush;
    onChange(serializeOdontogram(next) || null);
  }

  const Tooth = ({ n }: { n: number }) => {
    const s = map[n];
    const c = s ? TOOTH_STATE_COLOR[s] : null;
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => toggle(n)}
        title={s ? `${n} · ${TOOTH_STATE_LABEL[s]}` : `${n} · Sano`}
        aria-label={s ? `Diente ${n}: ${TOOTH_STATE_LABEL[s]}` : `Diente ${n}: sano`}
        aria-pressed={Boolean(s)}
        className="flex h-11 w-7 shrink-0 flex-col items-center justify-between rounded-b-xl rounded-t-md border-2 pb-1 pt-0.5 text-xs font-semibold text-slate-800 transition-colors disabled:cursor-default sm:w-8"
        style={{
          background: c?.bg ?? "#ffffff",
          borderColor: c?.border ?? "#cbd5e1",
          opacity: s === "ausente" ? 0.55 : 1,
          textDecoration: s === "ausente" ? "line-through" : undefined,
        }}
      >
        <span aria-hidden className="block h-2 w-3 rounded-full bg-black/10" />
        {n}
      </button>
    );
  };

  const arch = (teeth: readonly number[]) => (
    <div className="flex justify-center gap-1">
      {teeth.map((n, i) => (
        <span key={n} className={i === 7 ? "mr-2 flex" : "flex"}>
          <Tooth n={n} />
        </span>
      ))}
    </div>
  );

  return (
    <div className="space-y-3 rounded-lg border bg-subtle p-3">
      {!disabled && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-text-3 uppercase">Marcar como:</span>
          {TOOTH_STATES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setBrush(s)}
              aria-pressed={brush === s}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-medium ${
                brush === s ? "border-brand bg-brand-tint text-brand-text" : "border-border-strong text-text-2"
              }`}
            >
              <span
                aria-hidden
                className="h-3 w-3 rounded-sm border"
                style={{ background: TOOTH_STATE_COLOR[s].bg, borderColor: TOOTH_STATE_COLOR[s].border }}
              />
              {TOOTH_STATE_LABEL[s].split(" (")[0]}
            </button>
          ))}
        </div>
      )}
      <div className="overflow-x-auto pb-1">
        <div className="mx-auto w-max space-y-3">
          <p className="text-center text-xs font-semibold uppercase tracking-wide text-text-3">Superior</p>
          {arch(UPPER_TEETH)}
          {arch(LOWER_TEETH)}
          <p className="text-center text-xs font-semibold uppercase tracking-wide text-text-3">Inferior</p>
        </div>
      </div>
      <p className="text-xs text-text-2">{summarizeOdontogram(value)}</p>
    </div>
  );
}

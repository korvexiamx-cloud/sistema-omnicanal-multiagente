"use client";

import { useMemo, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  buildConfirmationTemplate,
  defaultWizardState,
  effectiveTemplate,
  renderConfirmation,
  SAMPLE_CONFIRMATION_DATA,
  type BookingMessageKind,
  type ConfirmationWizardInclude,
  type ConfirmationWizardState,
} from "@/lib/booking-confirmation";

/**
 * Ajustes → Agenda: los mensajes que recibe el cliente cuando su cita se confirma,
 * se mueve o se cancela. Cada uno se arma con «Armar con asistente» (casillas →
 * mensaje) y muestra su vista previa con datos de ejemplo. Los cambios se guardan
 * con el botón Guardar de la pantalla de Agenda.
 */

const COPY: Record<
  BookingMessageKind,
  { title: string; description: string; wizardTitle: string; saludo: string; cierre: string }
> = {
  confirmation: {
    title: "Mensaje de confirmación de cita",
    description:
      "Lo que recibe el cliente cuando su cita queda agendada: quién lo atiende, qué servicio, cuándo y dónde. Se llena solo con los datos reales de la cita; la línea de un dato que no existe (por ejemplo, el enlace en una cita presencial) no aparece.",
    wizardTitle: "Asistente para armar el mensaje de confirmación",
    saludo: "¡Tu cita está confirmada, {nombre}!",
    cierre: "Llega 10 minutos antes. Si necesitas cambiar tu cita, avísanos por aquí.",
  },
  reschedule: {
    title: "Mensaje de reagendamiento de cita",
    description:
      "Lo que recibe el cliente cuando su cita se mueve a otro horario (o cambia de persona): el nuevo día y hora y los demás datos de la cita. La línea de un dato que no existe no aparece.",
    wizardTitle: "Asistente para armar el mensaje de reagendamiento",
    saludo: "¡Tu cita se movió, {nombre}!",
    cierre: "Si necesitas cambiarla otra vez, avísanos por aquí.",
  },
  cancel: {
    title: "Mensaje de cancelación de cita",
    description:
      "Lo que recibe el cliente cuando su cita queda cancelada: cuál cita era y cómo volver a agendar. La línea de un dato que no existe no aparece.",
    wizardTitle: "Asistente para armar el mensaje de cancelación",
    saludo: "Tu cita fue cancelada, {nombre}.",
    cierre: "Cuando quieras agendar de nuevo, aquí estoy.",
  },
};

const INCLUDE_LABELS: { key: keyof ConfirmationWizardInclude; label: string }[] = [
  { key: "servicio", label: "Servicio" },
  { key: "fecha", label: "Fecha" },
  { key: "hora", label: "Hora" },
  { key: "profesional", label: "Quién atiende" },
  { key: "lugar", label: "Nombre del lugar" },
  { key: "direccion", label: "Dirección" },
  { key: "mapaGoogle", label: "Mapa de Google" },
  { key: "mapaApple", label: "Mapa de Apple" },
  { key: "enlace", label: "Enlace de la reunión (si es en línea)" },
  { key: "calendario", label: "Enlace para agregar la cita al calendario del cliente" },
  { key: "invitacion", label: "Invitación de Google Calendar (si el negocio invita por Google)" },
];

export function ConfirmationMessageCard({
  kind = "confirmation",
  value,
  onChange,
}: {
  kind?: BookingMessageKind;
  /** null = la plantilla por defecto. */
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const copy = COPY[kind];
  const usingDefault = !value?.trim();

  const preview = useMemo(
    () => renderConfirmation(effectiveTemplate(value, kind), SAMPLE_CONFIRMATION_DATA),
    [value, kind]
  );

  return (
    <>
      <CollapsibleCard title={copy.title} description={copy.description}>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => setWizardOpen(true)}>
            <Sparkles className="mr-1.5 h-4 w-4" />
            Armar con asistente
          </Button>
          {!usingDefault && (
            <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
              Restaurar la plantilla por defecto
            </Button>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-text-3">
            Vista previa {usingDefault ? "(plantilla por defecto)" : "(tu mensaje)"} con datos de ejemplo
          </p>
          <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted p-3 font-sans text-sm leading-relaxed">
            {preview}
          </pre>
        </div>
      </CollapsibleCard>

      {wizardOpen && (
        <Wizard
          kind={kind}
          onClose={() => setWizardOpen(false)}
          onUse={(template) => {
            onChange(template);
            setWizardOpen(false);
          }}
        />
      )}
    </>
  );
}

function Wizard({
  kind,
  onClose,
  onUse,
}: {
  kind: BookingMessageKind;
  onClose: () => void;
  onUse: (template: string) => void;
}) {
  const copy = COPY[kind];
  const [state, setState] = useState<ConfirmationWizardState>(() => defaultWizardState(kind));
  const template = useMemo(() => buildConfirmationTemplate(state, kind), [state, kind]);
  const preview = useMemo(() => renderConfirmation(template, SAMPLE_CONFIRMATION_DATA), [template]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={copy.wizardTitle}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-background shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">{copy.wizardTitle}</h2>
            <p className="text-xs text-text-3">
              Elige qué datos mostrar y cómo saludar; abajo ves cómo queda. No se guarda hasta que
              pulses Guardar en Agenda.
            </p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Cerrar" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid flex-1 gap-6 overflow-y-auto p-5 md:grid-cols-2">
          <div className="space-y-5">
            <div className="space-y-2">
              <Label>Datos que debe mostrar</Label>
              <div className="grid gap-1.5">
                {INCLUDE_LABELS.map(({ key, label }) => (
                  <label key={key} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={state.incluir[key]}
                      onChange={(e) =>
                        setState((s) => ({ ...s, incluir: { ...s.incluir, [key]: e.target.checked } }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <p className="text-xs text-text-3">
                Si un dato no existe en esa cita (p. ej. el enlace), esa línea no se manda.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Estilo</Label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={state.emojis}
                  onChange={(e) => setState((s) => ({ ...s, emojis: e.target.checked }))}
                />
                Usar emojis
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={state.usarNombre}
                  onChange={(e) => setState((s) => ({ ...s, usarNombre: e.target.checked }))}
                />
                Saludar al cliente por su nombre
              </label>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wiz-saludo">Frase de apertura (opcional)</Label>
              <Input
                id="wiz-saludo"
                value={state.saludo}
                placeholder={copy.saludo}
                onChange={(e) => setState((s) => ({ ...s, saludo: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wiz-cierre">Cierre (opcional)</Label>
              <Textarea
                id="wiz-cierre"
                rows={3}
                value={state.cierre}
                placeholder={copy.cierre}
                onChange={(e) => setState((s) => ({ ...s, cierre: e.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Así lo recibe el cliente</Label>
            <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted p-3 font-sans text-sm leading-relaxed">
              {preview}
            </pre>
            <p className="text-xs text-text-3">Vista previa con datos de ejemplo.</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onUse(template)}>Usar este mensaje</Button>
        </div>
      </div>
    </div>
  );
}

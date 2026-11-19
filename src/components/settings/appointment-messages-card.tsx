"use client";

import { useEffect, useRef, useState } from "react";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { FixedSystemRow } from "@/components/agent/fixed-system-row";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import type { Attachment } from "@/lib/message-attachments";
import {
  APPOINTMENT_FIXED_MESSAGES,
  defOf,
  mergeFixedGroup,
  parseFixedAttachments,
  parseFixedMessages,
  validateRecognizable,
  type FixedAttachments,
  type FixedMessageId,
  type FixedMessages,
} from "@/lib/fixed-messages";

/**
 * Negocio → Agenda: los textos fijos que el sistema manda al cancelar o mover una cita (confirmar, «sigue en pie»,
 * horarios para mover, «se queda como está»). Antes vivían en Agente → Mensajes fijos; TODO lo de citas está aquí.
 *
 * Se guardan en el mismo registro del agente que el resto de los mensajes fijos, pero cada pantalla manda solo sus ids
 * sobre lo último guardado (`mergeFixedGroup`): ninguna pisa a la otra. Autoguardado, sin botones.
 */
export function AppointmentMessagesCard() {
  const [values, setValues] = useState<FixedMessages | null>(null);
  const [att, setAtt] = useState<FixedAttachments>({});

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/agent/profile").catch(() => null);
      if (!res?.ok) return;
      const p = ((await res.json()) as { profile?: { fixedMessages?: unknown; fixedAttachments?: unknown } }).profile;
      setValues(parseFixedMessages(p?.fixedMessages));
      setAtt(parseFixedAttachments(p?.fixedAttachments));
    })();
  }, []);

  const errors = values
    ? APPOINTMENT_FIXED_MESSAGES.map((id) => [id, validateRecognizable(id, values[id] ?? "")] as const).filter(([, e]) => e)
    : [];

  // Mientras un texto no pase la validación NO se guarda (queda el último válido) y el error sigue en su fila.
  const lastValid = useRef<FixedMessages | null>(null);
  if (values && errors.length === 0) lastValid.current = values;

  const { status, retry } = useAutosave({
    value: lastValid.current ? { texts: lastValid.current, attachments: att } : null,
    ready: lastValid.current !== null,
    save: async (v) => {
      if (!v) return true;
      // Lo último guardado manda en todo lo que NO es de cita.
      const cur = await fetch("/api/agent/profile").catch(() => null);
      if (!cur?.ok) return false;
      const p = ((await cur.json()) as { profile?: { fixedMessages?: unknown; fixedAttachments?: unknown } }).profile;
      const texts = mergeFixedGroup(parseFixedMessages(p?.fixedMessages), v.texts, APPOINTMENT_FIXED_MESSAGES);
      const attachments = mergeFixedGroup(parseFixedAttachments(p?.fixedAttachments), v.attachments, APPOINTMENT_FIXED_MESSAGES);
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fixedMessages: texts, fixedAttachments: attachments }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
  });

  function setAttachments(id: FixedMessageId, list: Attachment[]) {
    setAtt((prev) => {
      const next = { ...prev };
      if (list.length > 0) next[id] = list;
      else delete next[id];
      return next;
    });
  }

  if (!values) return null;

  return (
    <CollapsibleCard
      title="Mensajes al cancelar o mover una cita"
      description="Lo que el sistema manda tal cual cuando el cliente quiere cancelar o cambiar su cita: confirmar, «sigue en pie», horarios para mover y «se queda como está». Se guarda solo."
    >
      <div className="space-y-3">
        {APPOINTMENT_FIXED_MESSAGES.map((id) => {
          const m = defOf(id);
          return (
            <FixedSystemRow
              key={id}
              label={m.label}
              hint={`${m.hint}${m.variables.length > 0 ? ` Puedes usar: ${m.variables.map((v) => `{${v}}`).join(", ")}.` : ""}`}
              original={m.default}
              value={values[id] ?? ""}
              error={errors.find(([e]) => e === id)?.[1] ?? null}
              onChange={(v) => setValues({ ...values, [id]: v })}
              attachments={att[id] ?? []}
              onAttachmentsChange={(list) => setAttachments(id, list)}
            />
          );
        })}
        <div className="flex flex-wrap items-center gap-3">
          <SaveIndicator status={status} onRetry={retry} />
          {errors.length > 0 && (
            <span className="text-xs text-warning-text">Corrige los textos marcados: mientras no estén bien, no se guardan.</span>
          )}
        </div>
      </div>
    </CollapsibleCard>
  );
}

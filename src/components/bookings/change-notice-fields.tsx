"use client";

import { Textarea } from "@/components/ui/textarea";

/**
 * Lo que acompaña a cancelar o reprogramar una cita desde el CRM: un motivo interno (opcional), un mensaje para el
 * cliente (opcional) y si se le avisa por su chat. Las tres cosas viajan juntas en el PATCH de la cita.
 */
export type ChangeExtras = { reason: string; clientMessage: string; notify: boolean };

export const EMPTY_CHANGE: ChangeExtras = { reason: "", clientMessage: "", notify: true };

/** Lo que se manda al servidor. Sin contacto a quien avisar (p. ej. un bloqueo) nunca se pide el aviso. */
export function changePayload(v: ChangeExtras, canNotify: boolean) {
  return {
    reason: v.reason.trim() || undefined,
    clientMessage: canNotify && v.notify ? v.clientMessage.trim() || undefined : undefined,
    notify: canNotify && v.notify,
  };
}

/** La ventana cerrada se explica según el canal: cada plataforma tiene su regla. */
const WINDOW_CLOSED: Record<string, string> = {
  whatsapp:
    "pasaron más de 24 horas desde su último mensaje de WhatsApp y ya no se le puede escribir libremente (solo con una plantilla aprobada)",
  instagram: "pasaron más de 7 días desde su último mensaje en Instagram y Meta ya no permite escribirle",
  messenger: "pasaron más de 7 días desde su último mensaje en Messenger y Meta ya no permite escribirle",
};

const WHY_NOT: Record<string, string> = {
  no_contact: "esta cita no tiene un contacto al que escribirle",
  no_conversation: "el contacto no tiene un chat abierto",
  window_closed: WINDOW_CLOSED.whatsapp as string,
  blocked: "el contacto está bloqueado",
  not_connected: "el canal del cliente no está conectado",
  test: "es una conversación de prueba",
  error: "falló el envío",
};

/** Texto para quien lo hizo cuando el aviso no salió (null = salió bien o no se pidió). */
export function noticeProblem(
  notice: { sent: boolean; reason?: string; channel?: string } | null | undefined,
  verb: string
): string | null {
  if (!notice || notice.sent) return null;
  const why =
    notice.reason === "window_closed"
      ? (WINDOW_CLOSED[notice.channel ?? "whatsapp"] ?? WHY_NOT.window_closed)
      : (WHY_NOT[notice.reason ?? "error"] ?? WHY_NOT.error);
  return `La cita se ${verb}, pero no se le pudo avisar al cliente: ${why}.`;
}

export function ChangeNoticeFields({
  value,
  onChange,
  canNotify,
  idPrefix,
}: {
  value: ChangeExtras;
  onChange: (v: ChangeExtras) => void;
  /** false = no hay a quién avisar (un bloqueo): solo el motivo interno. */
  canNotify: boolean;
  idPrefix: string;
}) {
  return (
    <div className="w-full space-y-2 text-sm">
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-reason`} className="text-xs font-medium text-text-2">
          Motivo (opcional, solo lo ve tu equipo)
        </label>
        <Textarea
          id={`${idPrefix}-reason`}
          rows={2}
          maxLength={500}
          value={value.reason}
          placeholder="Ej. El especialista no está disponible ese día"
          onChange={(e) => onChange({ ...value, reason: e.target.value })}
        />
      </div>
      {canNotify && (
        <>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border-strong"
              checked={value.notify}
              onChange={(e) => onChange({ ...value, notify: e.target.checked })}
            />
            Avisar al cliente por su chat
          </label>
          {value.notify && (
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-msg`} className="text-xs font-medium text-text-2">
                Mensaje para el cliente (opcional)
              </label>
              <Textarea
                id={`${idPrefix}-msg`}
                rows={2}
                maxLength={500}
                value={value.clientMessage}
                placeholder="Se agrega al aviso de siempre. Ej. Una disculpa, te propongo otro horario esta semana."
                onChange={(e) => onChange({ ...value, clientMessage: e.target.value })}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

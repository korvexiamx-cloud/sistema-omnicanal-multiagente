"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Trash2 } from "lucide-react";
import { ConfirmationMessageCard } from "@/components/settings/confirmation-message-card";
import { HolidaysCard } from "@/components/settings/holidays-card";
import { AppointmentMessagesCard } from "@/components/settings/appointment-messages-card";
import { ALL_TIMEZONES, TIMEZONE_GROUPS } from "@/lib/time/zones";
import { CONNECTOR_META, CONNECTOR_ORDER, type ConnectorId } from "@/lib/agenda-connectors";

/**
 * 015 — Ajustes → Agenda: mensajes de cita, etapa, seguimiento y recordatorios. El horario y las reglas de citas (descanso, aviso
 * mínimo, hasta cuándo) son de cada persona (su perfil → Agenda y horario); la duración y el cobro, del Catálogo. El botón
 * Guardar va hasta abajo de todo.
 */

type Settings = {
  slotMinutes: number;
  bufferMinutes: number;
  /** Aviso mínimo antes de una cita, en minutos. */
  minNoticeMinutes: number;
  maxDaysAhead: number;
  timezone: string;
  connector: ConnectorId;
  meetingLink: string | null;
  remindersEnabled: boolean;
  closeFlowEnabled: boolean;
  pendingHighlightEnabled: boolean;
  attentionLedEnabled: boolean;
  /** Bloqueo total de citas: el agente no ofrece, agenda, mueve ni cancela nada. */
  appointmentsBlocked: boolean;
  /** Por qué hay días sin atención; el agente lo explica al cliente. */
  closedDaysNote: string | null;
  /** «¿Cómo te fue?» unas horas después de terminar la cita. */
  postServiceEnabled: boolean;
  postServiceMessage: string | null;
  /** Agrupar citas: se ofrecen primero los huecos pegados a una cita del mismo día. */
  clusterBookings: boolean;
  inviteClients: boolean;
  calendarAlarms: number[];
  reminders: { id: string; minutesBefore: number; message: string | null; templateId: string | null }[];
  /** null = la plantilla por defecto del mensaje de confirmación. */
  confirmationMessage: string | null;
  rescheduleMessage: string | null;
  cancelMessage: string | null;
  /** null = al agendar, el trato avanza una etapa abierta (como siempre). */
  afterBookingStageId: string | null;
};

type StageOption = { id: string; name: string; kind: "open" | "won" | "lost" };

type TemplateOption = { id: string; name: string; status: string };

type Unit = "min" | "h" | "d";
const UNIT_MINUTES: Record<Unit, number> = { min: 1, h: 60, d: 1440 };
const UNIT_LABEL: Record<Unit, string> = { min: "minutos", h: "horas", d: "días" };

/** Fila editable de un recordatorio: "3" + "días" en vez de 4320 minutos. */
type ReminderRow = {
  key: string;
  amount: number;
  unit: Unit;
  message: string;
  templateId: string;
};

function toRow(r: Settings["reminders"][number]): ReminderRow {
  const unit: Unit = r.minutesBefore % 1440 === 0 ? "d" : r.minutesBefore % 60 === 0 ? "h" : "min";
  return {
    key: r.id,
    amount: r.minutesBefore / UNIT_MINUTES[unit],
    unit,
    message: r.message ?? "",
    templateId: r.templateId ?? "",
  };
}

let rowSeq = 0;
const newRowKey = () => `new_${Date.now()}_${rowSeq++}`;

export function AgendaClient({ children }: { children?: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [rows, setRows] = useState<ReminderRow[]>([]);
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [cfg, tpl, stg] = await Promise.all([
        fetch("/api/calendar/settings").catch(() => null),
        fetch("/api/templates").catch(() => null),
        fetch("/api/pipeline/stages").catch(() => null),
      ]);
      if (stg?.ok) {
        const data = (await stg.json()) as { stages: StageOption[] };
        setStages(data.stages.filter((s) => s.kind !== "lost"));
      }
      if (cfg?.ok) {
        const data = (await cfg.json()) as { settings: Settings };
        setSettings(data.settings);
        setRows(data.settings.reminders.map(toRow));
      }
      if (tpl?.ok) {
        const data = (await tpl.json()) as { templates: TemplateOption[] };
        setTemplates(data.templates.filter((t) => t.status === "approved"));
      }
    })();
  }, []);

  function patch(next: Partial<Settings>) {
    setSettings((s) => (s ? { ...s, ...next } : s));
  }

  function patchRow(key: string, next: Partial<ReminderRow>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...next } : r)));
  }

  function addRow() {
    // Sugiere un tiempo que aún no esté puesto: 1 día, luego 1 hora, luego 3 días.
    const taken = new Set(rows.map((r) => r.amount * UNIT_MINUTES[r.unit]));
    const suggestions: { amount: number; unit: Unit }[] = [
      { amount: 1, unit: "d" },
      { amount: 1, unit: "h" },
      { amount: 3, unit: "d" },
      { amount: 2, unit: "h" },
    ];
    const pick = suggestions.find((x) => !taken.has(x.amount * UNIT_MINUTES[x.unit])) ?? {
      amount: 30,
      unit: "min" as Unit,
    };
    setRows((prev) => [...prev, { key: newRowKey(), ...pick, message: "", templateId: "" }]);
  }

  // Autoguardado de toda la pantalla. El servidor devuelve los recordatorios con sus ids reales: eso reemplaza lo
  // que hay en pantalla y cuenta como «ya guardado» (si no, un recordatorio nuevo se duplicaría en cada guardado).
  const { status, retry } = useAutosave({
    value: settings ? { settings, rows } : null,
    ready: settings !== null,
    save: async (v) => {
      if (!v) return true;
      setError(null);
      const s = v.settings;
      const res = await fetch("/api/calendar/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slotMinutes: s.slotMinutes,
          bufferMinutes: s.bufferMinutes,
          minNoticeMinutes: s.minNoticeMinutes,
          maxDaysAhead: s.maxDaysAhead,
          timezone: s.timezone.trim(),
          connector: s.connector,
          meetingLink: s.meetingLink?.trim() ? s.meetingLink.trim() : null,
          remindersEnabled: s.remindersEnabled,
          closeFlowEnabled: s.closeFlowEnabled,
          pendingHighlightEnabled: s.pendingHighlightEnabled,
          attentionLedEnabled: s.attentionLedEnabled,
          appointmentsBlocked: s.appointmentsBlocked,
          closedDaysNote: s.closedDaysNote?.trim() ? s.closedDaysNote.trim() : null,
          postServiceEnabled: s.postServiceEnabled,
          postServiceMessage: s.postServiceMessage?.trim() ? s.postServiceMessage.trim() : null,
          clusterBookings: s.clusterBookings,
          inviteClients: s.inviteClients,
          calendarAlarms: s.calendarAlarms,
          confirmationMessage: s.confirmationMessage?.trim() ? s.confirmationMessage : null,
          rescheduleMessage: s.rescheduleMessage?.trim() ? s.rescheduleMessage : null,
          cancelMessage: s.cancelMessage?.trim() ? s.cancelMessage : null,
          afterBookingStageId: s.afterBookingStageId || null,
          reminders: v.rows.map((r) => ({
            id: r.key.startsWith("new_") ? undefined : r.key,
            minutesBefore: Math.round(r.amount * UNIT_MINUTES[r.unit]),
            message: r.message.trim() || null,
            templateId: r.templateId || null,
          })),
        }),
      }).catch(() => null);
      if (!res?.ok) {
        const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(data?.error?.message ?? "No se pudo guardar");
        return false;
      }
      const data = (await res.json()) as { settings: Settings };
      const nextRows = data.settings.reminders.map(toRow);
      setSettings(data.settings);
      setRows(nextRows);
      return { value: { settings: data.settings, rows: nextRows } };
    },
    delay: 1000,
  });

  if (!settings) return <p className="text-sm text-text-3">Cargando…</p>;

  const tzKnown = ALL_TIMEZONES.includes(settings.timezone);

  return (
    <div className="space-y-4">
      <CollapsibleCard
        title="Zona horaria del negocio"
      >
        <div className="max-w-md space-y-1.5">
          <Label htmlFor="tz">Zona horaria</Label>
          <Select id="tz" value={settings.timezone} onChange={(e) => patch({ timezone: e.target.value })}>
            {!tzKnown && <option value={settings.timezone}>{settings.timezone}</option>}
            {TIMEZONE_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.zones.map((z) => (
                  <option key={z.value} value={z.value}>
                    {z.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </div>
      </CollapsibleCard>

      <CollapsibleCard title="Videollamada de la cita">
        <div className="max-w-xl space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="meeting-connector">Cómo se entrega el enlace</Label>
            <Select
              id="meeting-connector"
              value={settings.connector}
              onChange={(e) => patch({ connector: e.target.value as ConnectorId })}
            >
              {CONNECTOR_ORDER.map((id) => (
                <option key={id} value={id}>
                  {CONNECTOR_META[id].label}
                </option>
              ))}
            </Select>
            <p className="text-xs text-text-3">{CONNECTOR_META[settings.connector].description}</p>
          </div>
          {settings.connector === "enlace-fijo" && (
            <div className="space-y-1.5">
              <Label htmlFor="meeting-link">Tu enlace de siempre</Label>
              <Input
                id="meeting-link"
                type="url"
                placeholder="https://meet.google.com/abc-defg-hij"
                value={settings.meetingLink ?? ""}
                onChange={(e) => patch({ meetingLink: e.target.value })}
              />
            </div>
          )}
          {settings.connector === "google-meet" && (
            <p className="text-xs text-text-3">
              Cada persona que atiende citas conecta su Google Calendar en Equipo → Miembros → Agenda. Si alguien
              no lo ha conectado, su cita se agenda igual y queda con «enlace pendiente» hasta que lo haga. Las
              reservas de un lugar (presenciales) no llevan videollamada.
            </p>
          )}
        </div>
      </CollapsibleCard>

      <ConfirmationMessageCard
        kind="confirmation"
        value={settings.confirmationMessage ?? null}
        onChange={(next) => patch({ confirmationMessage: next })}
      />
      <ConfirmationMessageCard
        kind="reschedule"
        value={settings.rescheduleMessage ?? null}
        onChange={(next) => patch({ rescheduleMessage: next })}
      />
      <ConfirmationMessageCard
        kind="cancel"
        value={settings.cancelMessage ?? null}
        onChange={(next) => patch({ cancelMessage: next })}
      />

      <AppointmentMessagesCard />

      <CollapsibleCard
        title="Etapa al agendar una cita"
      >
        <label className="block text-sm font-medium" htmlFor="after-booking-stage">
          Mover el trato a
        </label>
        <Select
          id="after-booking-stage"
          value={settings.afterBookingStageId ?? ""}
          onChange={(e) => patch({ afterBookingStageId: e.target.value || null })}
        >
          <option value="">Avanzar una etapa (como siempre)</option>
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </CollapsibleCard>

      <CollapsibleCard
        title="Días sin atención"
      >
        <label className="block text-sm">
          <span className="font-medium">Explicación para el cliente</span>
          <textarea
            value={settings.closedDaysNote ?? ""}
            onChange={(e) => patch({ closedDaysNote: e.target.value })}
            maxLength={500}
            rows={3}
            placeholder="Ej.: Los domingos y días festivos descansamos para atenderte mejor el resto de la semana."
            className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
          />
        </label>
      </CollapsibleCard>

      <HolidaysCard />

      <CalendarAlarmsCard value={settings.calendarAlarms} onChange={(next) => patch({ calendarAlarms: next })} />

      <CollapsibleCard title="Invitar al cliente por Google Calendar">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.inviteClients}
            onChange={(e) => patch({ inviteClients: e.target.checked })}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">Mandar al cliente la invitación de la cita a su correo</span>
            <span className="mt-1 block text-xs text-text-3">
              La cita se agrega al Google Calendar de quien atiende con el correo del cliente como invitado: Google le
              manda la invitación y, si la cita se mueve o se cancela, le actualiza o quita el evento solo. Necesita el
              Google Calendar de esa persona conectado (Equipo → Miembros → Agenda) y el correo del cliente: si todavía
              no lo tienes, el asistente se lo pide después de agendar. Sin correo o sin calendario conectado, el
              cliente recibe el enlace «Agregar a mi calendario».
            </span>
          </span>
        </label>
      </CollapsibleCard>

      <CollapsibleCard
        title="Agrupar citas"
      >
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.clusterBookings}
            onChange={(e) => patch({ clusterBookings: e.target.checked })}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">Ofrecer primero horarios pegados a una cita</span>
          </span>
        </label>
      </CollapsibleCard>

      <CollapsibleCard
        title="Mensaje después de la cita o la compra"
      >
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.postServiceEnabled}
            onChange={(e) => patch({ postServiceEnabled: e.target.checked })}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">Preguntarle al cliente cómo le fue</span>
          </span>
        </label>
        {settings.postServiceEnabled && (
          <label className="mt-3 block text-sm">
            <span className="font-medium">Mensaje (opcional)</span>
            <textarea
              value={settings.postServiceMessage ?? ""}
              onChange={(e) => patch({ postServiceMessage: e.target.value })}
              maxLength={500}
              rows={3}
              placeholder="¡Hola {nombre}! 😊 ¿Cómo te fue con {servicio}? Si algo no quedó como esperabas, cuéntame y lo resolvemos."
              className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </label>
        )}
      </CollapsibleCard>

      <CollapsibleCard
        title="Bloquear todas las citas"
      >
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.appointmentsBlocked}
            onChange={(e) => patch({ appointmentsBlocked: e.target.checked })}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="font-medium">Este negocio no maneja citas</span>
          </span>
        </label>
      </CollapsibleCard>

      <CollapsibleCard
        title="Seguimiento de citas por resolver"
      >
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.closeFlowEnabled}
              onChange={(e) => patch({ closeFlowEnabled: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="font-medium">Resolver citas pasadas registrando la venta</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.pendingHighlightEnabled}
              onChange={(e) => patch({ pendingHighlightEnabled: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="font-medium">Resaltar en amarillo las citas por resolver</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.attentionLedEnabled}
              onChange={(e) => patch({ attentionLedEnabled: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="font-medium">LED rojo en el menú</span>
            </span>
          </label>
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        title="Recordatorios automáticos de cita"
      >
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={settings.remindersEnabled}
            onChange={(e) => patch({ remindersEnabled: e.target.checked })}
            className="h-4 w-4"
          />
          Activar recordatorios
        </label>

        {settings.remindersEnabled && (
          <div className="mt-4 space-y-5">
            {rows.length === 0 && (
              <p className="text-sm text-text-3">Aún no hay recordatorios: agrega el primero.</p>
            )}
            {rows.map((row) => (
              <div
                key={row.key}
                className="space-y-2 border-t border-border pt-4 first:border-0 first:pt-0"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="number"
                    min={1}
                    value={row.amount}
                    onChange={(e) => patchRow(row.key, { amount: Number(e.target.value) })}
                    className="h-8 w-20"
                    aria-label="Cantidad"
                  />
                  <Select
                    value={row.unit}
                    onChange={(e) => patchRow(row.key, { unit: e.target.value as Unit })}
                    className="h-8 w-28"
                    aria-label="Unidad"
                  >
                    {(Object.keys(UNIT_LABEL) as Unit[]).map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABEL[u]}
                      </option>
                    ))}
                  </Select>
                  <span className="text-sm font-semibold">antes de la cita</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto"
                    aria-label="Quitar recordatorio"
                    onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="space-y-1.5">
                  <Label>Texto (ventana abierta)</Label>
                  <Textarea
                    rows={2}
                    value={row.message}
                    onChange={(e) => patchRow(row.key, { message: e.target.value })}
                    placeholder="Hola, te recordamos tu cita {{fecha}} — {{servicio}}."
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Plantilla (ventana cerrada)</Label>
                  <Select
                    value={row.templateId}
                    onChange={(e) => patchRow(row.key, { templateId: e.target.value })}
                  >
                    <option value="">Sin plantilla — se salta</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            ))}
            {rows.length < 6 && (
              <Button variant="outline" size="sm" onClick={addRow}>
                + Agregar recordatorio
              </Button>
            )}
          </div>
        )}
      </CollapsibleCard>

      {children}

      <div className="flex h-4 items-center gap-3">
        <SaveIndicator status={status} onRetry={retry} />
        {error && <span className="text-sm text-destructive">{error}</span>}
      </div>
    </div>
  );
}

/** La unidad más grande en que `minutes` queda exacto (1440 → 1 día, 90 → 90 minutos). */
function alarmDisplay(minutes: number): { amount: number; unit: Unit } {
  if (minutes % 1440 === 0) return { amount: minutes / 1440, unit: "d" };
  if (minutes % 60 === 0) return { amount: minutes / 60, unit: "h" };
  return { amount: minutes, unit: "min" };
}

/**
 * Alarmas del evento que el cliente agrega a SU calendario con «Agregar a mi calendario» (hasta 3). Suenan en el
 * calendario del cliente, sin gastar mensajes de WhatsApp. Son distintas de los recordatorios automáticos de WhatsApp.
 */
function CalendarAlarmsCard({ value, onChange }: { value: number[]; onChange: (next: number[]) => void }) {
  type Row = { key: string; amount: number; unit: Unit };
  const [rows, setRows] = useState<Row[]>(() => value.map((m, i) => ({ key: `a${i}`, ...alarmDisplay(m) })));
  const push = (next: Row[]) => {
    setRows(next);
    onChange(next.map((r) => Math.round(r.amount * UNIT_MINUTES[r.unit])).filter((m) => Number.isFinite(m) && m >= 1));
  };
  const patchRow = (key: string, p: Partial<Row>) => push(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  return (
    <CollapsibleCard title="Alarmas del calendario del cliente">
      <p className="mb-3 text-xs text-text-3">
        Cuando el cliente toca «Agregar a mi calendario», su calendario le avisa con estas alarmas (hasta 3). Son
        independientes de los recordatorios automáticos de WhatsApp.
      </p>
      <div className="space-y-2">
        {rows.length === 0 && <p className="text-sm text-text-3">Sin alarmas: el evento se agrega sin avisos.</p>}
        {rows.map((row) => (
          <div key={row.key} className="flex flex-wrap items-center gap-2">
            <Input
              type="number"
              min={1}
              value={row.amount}
              onChange={(e) => patchRow(row.key, { amount: Number(e.target.value) })}
              className="h-8 w-20"
              aria-label="Cantidad"
            />
            <Select
              value={row.unit}
              onChange={(e) => patchRow(row.key, { unit: e.target.value as Unit })}
              className="h-8 w-28"
              aria-label="Unidad"
            >
              {(Object.keys(UNIT_LABEL) as Unit[]).map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABEL[u]}
                </option>
              ))}
            </Select>
            <span className="text-sm font-semibold">antes de la cita</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Quitar alarma"
              onClick={() => push(rows.filter((r) => r.key !== row.key))}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </div>
      {rows.length < 3 && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => push([...rows, { key: `a${Date.now()}`, amount: 1, unit: "h" }])}
        >
          Agregar alarma
        </Button>
      )}
    </CollapsibleCard>
  );
}

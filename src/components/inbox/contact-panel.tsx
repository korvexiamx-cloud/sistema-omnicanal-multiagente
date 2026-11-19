"use client";
import { OperatorText } from "@/components/operator-provider";

import { isFallbackContactName } from "@/lib/profile-lookup";
import { RefreshProfileButton } from "@/components/inbox/refresh-profile-button";
import { AdWindowBadge } from "@/components/inbox/ad-window-badge";
import { cachedGet } from "@/lib/client-cache";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Sparkles, Trash2, UserRound } from "lucide-react";
import type {
  ConversationDto,
  FichaDto,
  FichaValue,
  StageDto,
} from "@/lib/types";
import { cn, formatPhone } from "@/lib/utils";
import { PRIORITY_LABELS } from "@/server/leads/priority";
import type { PriorityValue } from "@/lib/types";
import { ContactAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FichaPanel } from "@/components/ficha-panel";
import { ContactTags } from "./contact-tags";
import { ConsultationCard } from "./consultation-card";
import { ConversationTasks } from "@/components/tasks/conversation-tasks";
import { BlockHistory } from "@/components/contacts/block-dialog";
import { confirmDialog } from "@/components/ui/confirm-dialog";

const CHANNEL_ID_LABEL: Partial<Record<string, string>> = {
  messenger: "Messenger ID",
  instagram: "Instagram ID",
  telegram: "Telegram ID",
  email: "Correo",
};

const HANDOFF_LABELS: Record<string, string> = {
  cliente: "El cliente pidió un humano",
  modelo: "El agente decidió escalar",
  error: "Error del proveedor de IA",
  ventana: "Ventana de 24h cerrada",
  manual_reply: "Respondiste desde el teléfono — IA en pausa",
  pago: "Va a pagar: atención personal",
  baja: "Pidió no recibir más mensajes",
};

export function ContactPanel({
  conversation,
  agents = [],
  teams = [],
  refreshKey = 0,
  onPatchConversation,
  onTagsChanged,
  onClose,
}: {
  conversation: ConversationDto;
  agents?: { userId: string; name: string; photoUrl?: string | null }[];
  teams?: { id: string; name: string }[];
  /** Aumenta con cada evento SSE relevante: dispara un refetch en vivo. */
  refreshKey?: number;
  onPatchConversation: (patch: {
    aiEnabled?: boolean;
    followupsPaused?: boolean;
    reactivate?: boolean;
    assignedUserId?: string | null;
    assignedTeamId?: string | null;
  }) => Promise<void>;
  /** Cambió el juego de etiquetas del contacto: la lista de la bandeja debe refrescarse. */
  onTagsChanged?: () => void;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState("");
  const [ficha, setFicha] = useState<FichaDto>({});
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [stages, setStages] = useState<StageDto[]>([]);
  const [currentStageId, setCurrentStageId] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [priority, setPriority] = useState<PriorityValue | null>(null);
  const [priorityManual, setPriorityManual] = useState(false);
  // Estado global del agente: sin esto, el toggle "Respondiendo" mentiría
  // cuando el agente aún no se ha configurado/encendido.
  const [agentEnabled, setAgentEnabled] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);

  const contactId = conversation.contact.id;

  async function deleteConversation() {
    if (
      !await confirmDialog(
        "¿Eliminar esta conversación y todos sus mensajes? No se puede deshacer. El contacto y su lead se conservan."
      )
    )
      return;
    if (
      !await confirmDialog(
        "Última confirmación: ¿seguro que quieres eliminar DEFINITIVAMENTE esta conversación?"
      )
    )
      return;
    const res = await fetch(`/api/conversations/${conversation.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (res?.ok) window.location.href = "/comunicacion/bandeja";
  }

  const agentReady = aiConfigured && agentEnabled;
  // El control es la FUENTE DE VERDAD de la conversación: el agente in-process
  // y cualquier cerebro externo conectado por /api/bot/* respetan este flag,
  // así que el toggle opera siempre — `agentReady` solo matiza el texto.
  const aiActive = conversation.aiEnabled && !conversation.handoffAt;

  // Carga inicial (incluye notas): se re-ejecuta al cambiar de contacto.
  const refetch = useCallback(async () => {
    const [detail, stagesRes, agentRes] = await Promise.all([
      fetch(`/api/contacts/${contactId}`).then((r) => (r.ok ? r.json() : null)),
      cachedGet("/api/pipeline/stages").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/agent/profile").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null, null]);
    if (detail) {
      setNotes(detail.contact?.notes ?? "");
      setFicha(detail.contact?.ficha ?? {});
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
      setPriority(detail.lead?.priority ?? null);
      setPriorityManual(Boolean(detail.lead?.priorityManual));
    }
    if (stagesRes) setStages(stagesRes.stages);
    setAgentEnabled(Boolean(agentRes?.profile?.enabled));
    setAiConfigured(Boolean(agentRes?.aiConfigured));
    setNotesLoaded(true);
  }, [contactId]);

  // Refetch en vivo (etapa/lead + estado del agente) SIN tocar las notas, para
  // no pisar lo que el operador esté escribiendo. Lo dispara el SSE.
  const refreshLive = useCallback(async () => {
    const [detail, agentRes] = await Promise.all([
      fetch(`/api/contacts/${contactId}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/agent/profile").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (detail) {
      // La ficha SÍ se refresca en vivo: el agente la va llenando mientras la
      // conversación ocurre, y verla aparecer sola es justo para lo que sirve.
      // No pisa una edición a medias — el borrador vive dentro del panel.
      setFicha(detail.contact?.ficha ?? {});
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
      setPriority(detail.lead?.priority ?? null);
      setPriorityManual(Boolean(detail.lead?.priorityManual));
    }
    if (agentRes) {
      setAgentEnabled(Boolean(agentRes.profile?.enabled));
      setAiConfigured(Boolean(agentRes.aiConfigured));
    }
  }, [contactId]);

  useEffect(() => {
    setNotesLoaded(false);
    void refetch();
  }, [refetch]);

  useEffect(() => {
    if (!notesLoaded) return; // la carga inicial ya trae el estado fresco
    void refreshLive();
  }, [refreshKey, notesLoaded, refreshLive]);

  async function moveToStage(stageId: string) {
    if (!leadId || stageId === currentStageId) return;
    setCurrentStageId(stageId); // optimista
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stageId, position: 0 }),
    }).catch(() => null);
    void refreshLive();
  }

  /** Intención fijada a mano; `null` = volver a la automática. */
  async function changePriority(next: PriorityValue | null) {
    if (!leadId) return;
    setPriority(next ?? priority);
    setPriorityManual(next !== null);
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ priority: next }),
    }).catch(() => null);
    void refreshLive();
    onTagsChanged?.();
  }

  /** Manda SOLO lo que cambió: el servidor hace merge (ver `server/bot/ficha`). */
  async function saveFicha(patch: Record<string, FichaValue | null>) {
    setFicha((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      return next; // optimista: el refetch de abajo confirma
    });
    await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ficha: patch }),
    }).catch(() => null);
    void refreshLive();
  }

  async function saveNotes() {
    setSavingNotes(true);
    await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ notes }),
    }).catch(() => null);
    setSavingNotes(false);
  }

  const currentIndex = stages.findIndex((s) => s.id === currentStageId);

  return (
    <div className="flex h-full flex-col">
      <header className="sticky top-0 flex items-center justify-between border-b bg-background px-4 py-3">
        <h3 className="kicker text-text-2">Detalles</h3>
        <button
          onClick={onClose}
          aria-label="Ocultar panel"
          className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* «Ayúdame»: lo que el agente no supo y le dijo al cliente que confirmaría. */}
        <ConsultationCard conversationId={conversation.id} aiActive={aiActive} refreshKey={refreshKey} />
        {/* Bloqueo interno del CRM: motivo, quién y cuándo, más el historial. */}
        {(conversation.blocked) && (
          <section className="space-y-2 border-b border-danger-soft bg-danger-tint p-4 text-xs text-danger-text">
            <p>
              <b>Contacto bloqueado</b> · {conversation.blocked.reasonLabel}
              {conversation.blocked.note ? ` — ${conversation.blocked.note}` : ""}
            </p>
            <p className="text-xs">
              {conversation.blocked.byName ? `Por ${conversation.blocked.byName} · ` : ""}
              {new Date(conversation.blocked.at).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}
            </p>
          </section>
        )}
        {/* Contacto */}
        <section className="border-b p-4">
          <div className="flex items-center gap-3">
            <ContactAvatar
              name={conversation.contact.name}
              seed={conversation.contact.id}
              photoUrl={conversation.contact.photoUrl}
              size="md"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight">
                {conversation.contact.name}
              </p>
              <p className="truncate text-xs text-text-3">
                {conversation.contact.channelId
                  ? `${CHANNEL_ID_LABEL[conversation.channel] ?? "ID"}: ${conversation.contact.channelId}`
                  : formatPhone(conversation.contact.phone)}
              </p>
            </div>
          </div>
          {/* Sin nombre real o sin foto en Messenger/Instagram: se puede volver a pedir a Meta y se explica el motivo. */}
          {(conversation.channel === "messenger" || conversation.channel === "instagram") &&
            (isFallbackContactName(conversation.contact.name) || !conversation.contact.photoUrl) && (
              <RefreshProfileButton contactId={conversation.contact.id} />
            )}

          {conversation.handoffAt && (
            <div className="mt-3 rounded-md border border-warning-soft bg-warning-tint p-3">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-warning-text">
                <UserRound className="h-4 w-4" strokeWidth={1.7} /> Atención humana
              </p>
              <p className="mt-1 text-xs text-warning-text opacity-80">
                {HANDOFF_LABELS[conversation.handoffReason ?? ""] ??
                  "La IA está en pausa en esta conversación."}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2 w-full"
                onClick={() => void onPatchConversation({ reactivate: true })}
              >
                Reactivar IA
              </Button>
            </div>
          )}

          <AdWindowBadge until={conversation.adWindowUntil} className="mt-3" />
          <div className="mt-3 rounded-md border bg-subtle px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">IA en esta conversación</p>
                <p className="text-xs text-text-3">
                  {conversation.handoffAt
                    ? "En pausa · atención humana"
                    : !conversation.aiEnabled
                      ? "En pausa"
                      : agentReady
                        ? "Respondiendo"
                        : "Activada"}
                </p>
              </div>
              <button
                role="switch"
                aria-checked={aiActive}
                aria-label="IA en esta conversación"
                onClick={() => {
                  void onPatchConversation({
                    aiEnabled: !conversation.aiEnabled,
                  });
                }}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors",
                  aiActive ? "bg-brand" : "bg-border-strong"
                )}
              >
                <span
                  className={cn(
                    "h-4 w-4 rounded-full bg-knob shadow-sm transition-transform",
                    aiActive ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-3 border-t pt-2.5">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">Seguimientos automáticos</p>
                <p className="text-xs text-text-3">
                  {conversation.followupsPausedAt
                    ? "En pausa · el cliente dijo no o está evaluando"
                    : !aiActive
                      ? "En pausa · atención humana"
                      : conversation.nextBookingAt
                        ? `En pausa · tiene una cita el ${new Date(conversation.nextBookingAt).toLocaleDateString("es-MX", { day: "numeric", month: "short" }).replace(".", "")}`
                        : "Activos"}
                </p>
              </div>
              <button
                role="switch"
                aria-checked={!conversation.followupsPausedAt}
                aria-label="Seguimientos automáticos"
                onClick={() => {
                  void onPatchConversation({
                    followupsPaused: !conversation.followupsPausedAt,
                  });
                }}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors",
                  !conversation.followupsPausedAt ? "bg-brand" : "bg-border-strong"
                )}
              >
                <span
                  className={cn(
                    "h-4 w-4 rounded-full bg-knob shadow-sm transition-transform",
                    !conversation.followupsPausedAt ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>

            {notesLoaded && !agentReady && (
              <div className="mt-2.5 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-2.5">
                <Sparkles
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text"
                  strokeWidth={1.7}
                />
                <p className="text-xs leading-relaxed text-warning-text">
                  {aiConfigured
                    ? <OperatorText text="El agente de {operador} no responde por su cuenta. Configura lo básico y enciéndelo (o conecta tu propio bot por la API)." />
                    : "Falta conectar un proveedor de IA en Ajustes → IA para que el agente responda, o conecta tu propio bot por la API."}
                  {aiConfigured && (
                    <Link
                      href="/inteligencia/agente"
                      className="ml-1 whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                    >
                      Configurar agente →
                    </Link>
                  )}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Etiquetas: distinguen al contacto, aparte del pipeline y las tareas. */}
        <ContactTags contactId={contactId} refreshKey={refreshKey} onChanged={onTagsChanged} />

        {/* Intención de compra: automática, pero se puede fijar a mano. */}
        {leadId && (
          <section className="border-b p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="kicker">Intención</p>
              {priorityManual && (
                <button
                  onClick={() => void changePriority(null)}
                  className="text-xs text-text-3 underline underline-offset-2 hover:text-foreground"
                >
                  Volver a automática
                </button>
              )}
            </div>
            <div role="radiogroup" aria-label="Intención" className="grid grid-cols-3 gap-1.5">
              {(["baja", "media", "alta"] as const).map((v) => (
                <button
                  key={v}
                  role="radio"
                  aria-checked={priority === v}
                  onClick={() => void changePriority(v)}
                  className={cn(
                    "rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors",
                    priority === v
                      ? "border-brand bg-brand-soft text-brand-text"
                      : "text-text-2 hover:border-brand hover:text-foreground"
                  )}
                >
                  {PRIORITY_LABELS[v]}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-text-3">
              {priorityManual ? "Fijada por ti." : "Automática: según etapa, citas, actividad y si pidió una persona."}
            </p>
          </section>
        )}

        {/* Stepper de etapa */}
        {stages.length > 0 && leadId && (
          <section className="border-b p-4">
            <p className="kicker mb-3">Etapa del pipeline</p>
            <ol>
              {stages.map((s, i) => {
                const done = currentIndex >= 0 && i < currentIndex;
                const current = s.id === currentStageId;
                return (
                  <li key={s.id} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < stages.length - 1 && (
                      <span
                        className={cn(
                          "absolute left-[7px] top-4 h-full w-px",
                          done ? "bg-brand" : "bg-border-strong"
                        )}
                      />
                    )}
                    <button
                      onClick={() => void moveToStage(s.id)}
                      aria-label={`Mover a ${s.name}`}
                      className={cn(
                        "relative z-10 mt-0.5 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full transition-colors",
                        done && "bg-brand text-brand-fg",
                        current && "bg-brand ring-4 ring-brand-soft",
                        !done && !current && "border border-border-strong bg-background hover:border-brand"
                      )}
                    >
                      {done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </button>
                    <button
                      onClick={() => void moveToStage(s.id)}
                      className={cn(
                        "text-left text-[13px]",
                        current ? "font-[650] text-brand-text" : "text-text-2 hover:text-foreground"
                      )}
                    >
                      {s.name}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* Ficha: lo que se SABE del lead. Va antes de Notas —lo que alguien
            OPINA— porque es lo que se consulta a mitad de una conversación. */}
        <FichaPanel ficha={ficha} onSave={saveFicha} />

        <ConversationTasks
          contactId={contactId}
          contactName={conversation.contact.name}
          conversationId={conversation.id}
        />

        {/* Historial de bloqueos (si alguna vez lo estuvo). */}
        <div className="px-4 pb-2">
          <BlockHistory contactId={contactId} refreshKey={conversation.blocked ? 1 : 0} />
        </div>

        {/* Notas */}
        <section className="p-4">
          <p className="kicker mb-2">Notas</p>
          <Textarea
            rows={5}
            placeholder="Notas internas sobre este contacto…"
            value={notes}
            disabled={!notesLoaded}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            disabled={savingNotes || !notesLoaded}
            onClick={() => void saveNotes()}
          >
            {savingNotes ? "Guardando…" : "Guardar notas"}
          </Button>
        </section>

        <section className="mt-4 space-y-2 border-t pt-3">
          <p className="kicker text-text-2">Asignación</p>
          <label className="block text-xs text-text-3">
            Agente
            {(() => {
              const a = agents.find((x) => x.userId === conversation.assignedUserId);
              return a ? (
                <span className="mt-1 flex items-center gap-2 text-sm text-foreground">
                  <ContactAvatar name={a.name} seed={a.userId} photoUrl={a.photoUrl} size="sm" />
                  <span className="truncate">{a.name}</span>
                </span>
              ) : null;
            })()}
            <select
              className="mt-1 h-8 w-full rounded-md border border-border-strong bg-background px-2 text-sm text-foreground"
              value={conversation.assignedUserId ?? ""}
              onChange={(e) =>
                void onPatchConversation({ assignedUserId: e.target.value || null })
              }
            >
              <option value="">Sin asignar</option>
              {agents.map((a) => (
                <option key={a.userId} value={a.userId}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-text-3">
            Equipo
            <select
              className="mt-1 h-8 w-full rounded-md border border-border-strong bg-background px-2 text-sm text-foreground"
              value={conversation.assignedTeamId ?? ""}
              onChange={(e) =>
                void onPatchConversation({ assignedTeamId: e.target.value || null })
              }
            >
              <option value="">Sin equipo</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="mt-4 border-t pt-3">
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => void deleteConversation()}
          >
            <Trash2 className="h-4 w-4" /> Eliminar conversación
          </Button>
        </section>
      </div>
    </div>
  );
}

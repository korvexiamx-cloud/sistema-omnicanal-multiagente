"use client";

import { cachedGet } from "@/lib/client-cache";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Ban, BellOff, BellRing, ChevronLeft, FileText, PanelRight, ShieldCheck } from "lucide-react";
import { useCan } from "@/components/permissions-provider";
import { BlockDialog, unblockContact } from "@/components/contacts/block-dialog";
import { blockReasonLabel } from "@/lib/contact-block";
import { WindowStatus } from "@/components/inbox/window-status";
import { cn, formatPhone } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import type { ConversationDto, MessageDto } from "@/lib/types";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { useEvents } from "@/components/use-events";
import { ConversationList } from "./conversation-list";
import { useInboxList } from "./use-inbox-list";
import { MessageThread } from "./message-thread";
import { Composer } from "./composer";
import { ContactPanel } from "./contact-panel";
import { ProposalDialog } from "./proposal-dialog";
import { requestNavRefresh } from "@/lib/nav-counters";

/**
 * Texto que ya salió del compositor pero cuyo POST todavía viaja. Existe solo
 * en el cliente: se pinta como burbuja "enviando" para que escribir el
 * siguiente renglón no espere a Meta (~1,5 s de ida y vuelta).
 */
type PendingOut = {
  id: string;
  conversationId: string;
  text: string;
  createdAt: string;
};

/**
 * `xl` es el umbral donde caben las tres columnas (lista + hilo + detalles).
 * Debajo, el panel de detalles flota sobre el hilo. Debe coincidir con el
 * breakpoint `xl:` que usan las clases de la sección de detalles.
 */
const PANEL_MEDIA_QUERY = "(min-width: 1280px)";
const isWideEnoughForPanel = () =>
  typeof window !== "undefined" && window.matchMedia(PANEL_MEDIA_QUERY).matches;

export function InboxClient({ channels }: { channels: readonly Channel[] }) {
  const multiChannel = channels.length > 1;
  // Bandeja paginada: el servidor filtra, busca y cuenta (ver use-inbox-list).
  const { data: inboxData, loadingMore, refetch: refetchConversations, setParams, loadMore, focus } = useInboxList();
  const conversations = inboxData?.conversations ?? null;
  // La conversación abierta (o de un enlace directo) que el filtro/página actual no incluye.
  const [extra, setExtra] = useState<ConversationDto | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [reactError, setReactError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingOut[]>([]);
  // Arranca cerrado: en pantallas angostas el panel de detalles es un cajón
  // ENCIMA del hilo, así que abrirlo por defecto taparía la conversación. El
  // efecto de abajo lo abre solo si de veras hay tres columnas de ancho.
  const [panelOpen, setPanelOpen] = useState(false);
  // Lista contraída (solo nombres): doble clic en la lista la alterna. Solo en pantallas anchas;
  // en el celular la lista ya ocupa toda la pantalla y no tiene caso adelgazarla.
  const [compactPref, setCompactPref] = useState(false);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    try {
      setCompactPref(localStorage.getItem("inbox-compact") === "1");
    } catch {
      /* sin almacenamiento: queda expandida */
    }
    const mq = window.matchMedia("(min-width: 768px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const listCompact = compactPref && wide;
  const toggleListCompact = useCallback(() => {
    setCompactPref((c) => {
      try {
        localStorage.setItem("inbox-compact", c ? "0" : "1");
      } catch {
        /* no pasa nada: solo no se recuerda */
      }
      return !c;
    });
  }, []);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const canBlock = useCan("contacts_block");
  const [agents, setAgents] = useState<{ userId: string; name: string; photoUrl?: string | null }[]>([]);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const agentNames = useMemo(
    () => Object.fromEntries(agents.map((a) => [a.userId, a.name])),
    [agents]
  );
  const agentPhotos = useMemo(
    () => Object.fromEntries(agents.flatMap((a) => (a.photoUrl ? [[a.userId, a.photoUrl] as const] : []))),
    [agents]
  );
  useEffect(() => {
    void Promise.all([
      cachedGet("/api/settings/team").then((r) => (r.ok ? r.json() : null)),
      cachedGet("/api/settings/teams").then((r) => (r.ok ? r.json() : null)),
    ]).then(([t, tm]) => {
      if (t) {
        setAgents(t.members.map((m: { userId: string; name: string; photoUrl?: string | null }) => ({ userId: m.userId, name: m.name, photoUrl: m.photoUrl ?? null })));
      }
      if (tm) setTeams(tm.teams.map((x: { id: string; name: string }) => ({ id: x.id, name: x.name })));
    }).catch(() => null);
  }, []);
  // Se incrementa con cada evento SSE que puede cambiar la etapa/lead o el
  // estado del agente: el panel de detalles lo observa y refetch en vivo.
  const [detailRev, setDetailRev] = useState(0);

  useEffect(() => {
    if (!isWideEnoughForPanel()) return;
    // Se lee también la llave anterior para no perder la preferencia ya guardada.
    setPanelOpen((localStorage.getItem("crm.panelOpen") ?? localStorage.getItem("vocero.panelOpen")) !== "false");
  }, []);
  const togglePanel = useCallback((open: boolean) => {
    setPanelOpen(open);
    // La preferencia es de escritorio: abrir el cajón en el teléfono no debe
    // reescribir cómo queda la Bandeja en la computadora.
    if (isWideEnoughForPanel()) {
      localStorage.setItem("crm.panelOpen", String(open));
    }
  }, []);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const tmpSeq = useRef(0);
  // Los envíos salen en fila: el compositor ya no espera, pero WhatsApp debe
  // recibir "hola" antes que el renglón siguiente. Sin esta cadena, dos POST
  // simultáneos pueden llegar a Meta en desorden.
  const sendQueue = useRef<Promise<unknown>>(Promise.resolve());

  const refetchMessages = useCallback(async (conversationId: string) => {
    const res = await fetch(
      `/api/conversations/${conversationId}/messages`
    ).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { messages: MessageDto[] };
    if (selectedIdRef.current === conversationId) setMessages(data.messages);
  }, []);

  useEffect(() => {
    void refetchConversations();
  }, [refetchConversations]);

  const select = useCallback(
    (id: string) => {
      setSelectedId(id);
      setMessages([]);
      void refetchMessages(id);
      void fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ markRead: true }),
      }).then(requestNavRefresh, () => undefined);
    },
    [refetchMessages]
  );

  // Enlace directo desde Contactos/Pipeline: /inbox?contact=<id>
  const searchParams = useSearchParams();
  const contactParam = searchParams.get("contact");
  useEffect(() => {
    if (!contactParam || selectedIdRef.current) return;
    if (!conversations) return;
    const match = conversations.find((c) => c.contact.id === contactParam);
    if (match) return select(match.id);
    // Puede no estar en la página cargada: se pide directo.
    void focus({ contactId: contactParam }).then((c) => {
      if (c && !selectedIdRef.current) {
        setExtra(c);
        select(c.id);
      }
    });
  }, [contactParam, conversations, select, focus]);
  // Enlace directo desde un ticket: /inbox?conversation=<id>
  const conversationParam = searchParams.get("conversation");
  useEffect(() => {
    if (!conversationParam || selectedIdRef.current) return;
    if (!conversations) return;
    const match = conversations.find((c) => c.id === conversationParam);
    if (match) return select(match.id);
    void focus({ conversationId: conversationParam }).then((c) => {
      if (c && !selectedIdRef.current) {
        setExtra(c);
        select(c.id);
      }
    });
  }, [conversationParam, conversations, select, focus]);

  /** El negocio reacciona (o quita su reacción) a un mensaje del cliente: se ve al instante y se revierte si Meta no la acepta. */
  async function react(messageId: string, emoji: string | null) {
    const conversationId = selectedIdRef.current;
    if (!conversationId) return;
    let previous: string | null = null;
    setReactError(null);
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        previous = m.reactionOut;
        return { ...m, reactionOut: emoji };
      })
    );
    const res = await fetch(`/api/conversations/${conversationId}/messages/${messageId}/reaction`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ emoji }),
    }).catch(() => null);
    if (res?.ok) return;
    const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactionOut: previous } : m)));
    setReactError(data?.error?.message ?? "No se pudo enviar la reacción");
    window.setTimeout(() => setReactError(null), 6000);
  }

  useEvents({
    // «Ayúdame»: el agente abrió una consulta (o alguien la contestó): la tarjeta del panel se relee.
    onConsultationUpdated: () => setDetailRev((v) => v + 1),
    onMessageNew: ({ conversationId, message }) => {
      if (selectedIdRef.current === conversationId) {
        const m = message as MessageDto;
        setMessages((prev) =>
          prev.some((x) => x.id === m.id) ? prev : [...prev, m]
        );
        void fetch(`/api/conversations/${conversationId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ markRead: true }),
        }).then(requestNavRefresh, () => undefined);
      }
      void refetchConversations();
      // Un entrante nuevo puede crear/mover el lead: refresca el panel.
      setDetailRev((v) => v + 1);
    },
    onMessageUpdated: ({ conversationId, message }) => {
      if (selectedIdRef.current !== conversationId) return;
      const m = message as MessageDto;
      setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
    },
    onMessageStatus: ({ conversationId, messageId, status, error }) => {
      if (selectedIdRef.current !== conversationId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                status: status as MessageDto["status"],
                error: error ?? null,
              }
            : m
        )
      );
    },
    onConversationUpdated: () => {
      void refetchConversations();
      // El agente movió de etapa o cambió el handoff: refresca el panel en vivo.
      setDetailRev((v) => v + 1);
    },
    onReconnect: () => {
      // Catch-up tras reconexión (contrato sse.md): refetch completo.
      void refetchConversations();
      if (selectedIdRef.current) void refetchMessages(selectedIdRef.current);
      setDetailRev((v) => v + 1);
    },
  });

  const selected =
    conversations?.find((c) => c.id === selectedId) ?? (extra && extra.id === selectedId ? extra : null);

  // Si el filtro o la página dejan fuera la conversación abierta, se sigue mostrando (y se mantiene al día).
  useEffect(() => {
    if (!selectedId || !conversations || conversations.some((c) => c.id === selectedId)) return;
    void focus({ conversationId: selectedId }).then((c) => c && setExtra(c));
  }, [selectedId, conversations, focus]);

  /**
   * Hilo visible = lo confirmado + lo que aún viaja. El mensaje real puede
   * llegar por refetch o por SSE antes de que retiremos el provisional, así
   * que cada pendiente se empareja con UN mensaje real (no por texto suelto:
   * mandar "hola" dos veces seguidas no debe borrar la segunda burbuja).
   */
  const thread = useMemo(() => {
    const propios = pending.filter((p) => p.conversationId === selectedId);
    if (propios.length === 0) return messages;
    const emparejados = new Set<string>();
    const visibles = propios.filter((p) => {
      const real = messages.find(
        (m) =>
          !emparejados.has(m.id) &&
          m.direction === "out" &&
          m.text === p.text &&
          Date.parse(m.createdAt) >= Date.parse(p.createdAt) - 60_000
      );
      if (real) emparejados.add(real.id);
      return !real;
    });
    if (visibles.length === 0) return messages;
    return [
      ...messages,
      ...visibles.map<MessageDto>((p) => ({
        id: p.id,
        conversationId: p.conversationId,
        direction: "out",
        type: "text",
        text: p.text,
        status: "pending",
        error: null,
        aiGenerated: false,
        sentByUserId: null,
        origin: "operator",
        reactionIn: null,
        reactionOut: null,
        media: null,
        createdAt: p.createdAt,
      })),
    ];
  }, [messages, pending, selectedId]);

  /**
   * El compositor NO espera a que esto termine: limpia su campo al instante y
   * aquí se pinta la burbuja "enviando". Si el envío falla, la burbuja se
   * retira y el error vuelve al compositor, que devuelve el texto — un mensaje
   * jamás se pierde en silencio.
   */
  const sendText = useCallback(
    async (text: string): Promise<string | null> => {
      const conversationId = selectedIdRef.current;
      if (!conversationId) return "Sin conversación seleccionada";

      const tmpId = `tmp_${++tmpSeq.current}`;
      setPending((prev) => [
        ...prev,
        {
          id: tmpId,
          conversationId,
          text,
          createdAt: new Date().toISOString(),
        },
      ]);
      const drop = () => setPending((prev) => prev.filter((p) => p.id !== tmpId));

      const run = async (): Promise<string | null> => {
        const res = await fetch(`/api/conversations/${conversationId}/messages`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text }),
        }).catch(() => null);
        if (!res) {
          drop();
          return "Sin conexión con el servidor";
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          drop();
          return data?.error?.message ?? "No se pudo enviar el mensaje";
        }
        // Primero traer el mensaje real, después quitar el provisional: al
        // revés, la burbuja parpadearía.
        await refetchMessages(conversationId);
        drop();
        void refetchConversations();
        return null;
      };

      const queued = sendQueue.current.then(run, run);
      sendQueue.current = queued.catch(() => null);
      return queued;
    },
    [refetchMessages, refetchConversations]
  );

  const patchConversation = useCallback(
    async (patch: {
      aiEnabled?: boolean;
      followupsPaused?: boolean;
      reactivate?: boolean;
      assignedUserId?: string | null;
      assignedTeamId?: string | null;
    }) => {
      if (!selectedIdRef.current) return;
      await fetch(`/api/conversations/${selectedIdRef.current}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      }).catch(() => null);
      void refetchConversations();
    },
    [refetchConversations]
  );

  return (
    <div className="flex h-full">
      {/* Móvil: una columna a la vez. La lista cede la pantalla completa al
          hilo en cuanto hay conversación elegida (patrón maestro-detalle). */}
      <section
        className={cn(
          "w-full shrink-0 overflow-hidden border-r transition-[width] duration-200",
          listCompact ? "md:w-[230px]" : "md:w-[320px] lg:w-[380px] 2xl:w-[480px]",
          selected && "max-md:hidden"
        )}
      >
        <ConversationList
          data={inboxData}
          onParamsChange={setParams}
          onLoadMore={loadMore}
          loadingMore={loadingMore}
          channels={channels}
          selectedId={selectedId}
          compact={listCompact}
          onToggleCompact={toggleListCompact}
          onSelect={select}
          onSeeded={() => void refetchConversations()}
        />
      </section>

      <section
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          !selected && "max-md:hidden"
        )}
      >
        {selected ? (
          <>
            <header className="flex items-center justify-between gap-1 border-b bg-background px-2 py-2.5 md:px-4">
              {/* Volver a la lista: en móvil el hilo ocupa toda la pantalla. */}
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Volver a las conversaciones"
                className="shrink-0 rounded-md p-1.5 text-text-2 hover:bg-accent hover:text-foreground md:hidden"
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-3 p-1">
                <ContactAvatar
                  name={selected.contact.name}
                  seed={selected.contact.id}
                  photoUrl={selected.contact.photoUrl}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-1.5 text-[15px] font-bold leading-tight tracking-tight">
                    {multiChannel && <ChannelBadge channel={selected.channel} />}
                    <span className="truncate">{selected.contact.name}</span>
                  </p>
                  <p
                    className={cn(
                      "mt-0.5 font-mono text-xs tracking-[0.04em]",
                      selected.windowOpen
                        ? "font-medium text-success-text"
                        : "text-text-3"
                    )}
                  >
                    {selected.windowOpen
                      ? (
                        <WindowStatus
                          conversationId={selected.id}
                          channel={selected.channel}
                          windowOpen={selected.windowOpen}
                          remainingMs={selected.windowRemainingMs}
                          adWindowUntil={selected.adWindowUntil}
                        />
                      )
                      : selected.channel === "email" && selected.contact.channelId
                        ? selected.contact.channelId
                      : selected.contact.phone
                        ? formatPhone(selected.contact.phone)
                        : // Instagram no tiene teléfono: decir "Sin teléfono"
                          // sería contestar una pregunta que nadie hizo.
                          CHANNEL_LABEL[selected.channel]}
                  </p>
                </div>
              </div>
              {canBlock && (
                <button
                  onClick={() => {
                    if (!selected.blocked) return setBlockOpen(true);
                    void unblockContact(selected.contact.id).then(() => void refetchConversations());
                  }}
                  title={selected.blocked ? "Desbloquear contacto" : "Bloquear contacto (solo dentro del CRM)"}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    selected.blocked
                      ? "border-danger-soft bg-danger-tint text-danger-text"
                      : "border-border-strong text-text-2 hover:border-text-3 hover:text-foreground"
                  )}
                >
                  {selected.blocked ? <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.7} /> : <Ban className="h-3.5 w-3.5" strokeWidth={1.7} />}
                  <span className="max-2xl:hidden">{selected.blocked ? "Desbloquear" : "Bloquear contacto"}</span>
                </button>
              )}
              <button
                onClick={() => setProposalOpen(true)}
                title="Enviar propuesta formal en PDF"
                className="flex shrink-0 items-center gap-1.5 rounded-full border border-border-strong px-2.5 py-1.5 text-xs font-medium text-text-2 transition-colors hover:border-text-3 hover:text-foreground"
              >
                <FileText className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span className="max-sm:hidden">Propuesta</span>
              </button>
              <button
                onClick={() =>
                  void patchConversation({
                    followupsPaused: !selected.followupsPausedAt,
                  })
                }
                aria-pressed={Boolean(selected.followupsPausedAt)}
                title={
                  selected.followupsPausedAt
                    ? "Seguimientos en pausa: clic para reactivarlos"
                    : "Seguimientos activos: clic para pausarlos"
                }
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors",
                  selected.followupsPausedAt
                    ? "border-warning-soft bg-warning-tint text-warning-text"
                    : "border-border-strong text-text-2 hover:border-text-3 hover:text-foreground"
                )}
              >
                {selected.followupsPausedAt ? (
                  <BellOff className="h-3.5 w-3.5" strokeWidth={1.7} />
                ) : (
                  <BellRing className="h-3.5 w-3.5" strokeWidth={1.7} />
                )}
                <span className="max-sm:hidden">
                  {selected.followupsPausedAt ? "Seguimientos en pausa" : "Pausar seguimientos"}
                </span>
              </button>
              {!panelOpen && (
                <button
                  onClick={() => togglePanel(true)}
                  aria-label="Mostrar detalles"
                  className="shrink-0 rounded-full border border-border-strong p-1.5 text-text-3 transition-colors hover:border-text-3 hover:text-foreground"
                >
                  <PanelRight className="h-4 w-4" strokeWidth={1.7} />
                </button>
              )}
            </header>
            {blockOpen && (
              <BlockDialog
                contactId={selected.contact.id}
                contactName={selected.contact.name}
                onClose={() => setBlockOpen(false)}
                onDone={() => {
                  setBlockOpen(false);
                  void refetchConversations();
                }}
              />
            )}
            {proposalOpen && selectedIdRef.current && (
              <ProposalDialog
                conversationId={selectedIdRef.current}
                onClose={() => setProposalOpen(false)}
                onSent={() => {
                  setProposalOpen(false);
                  if (selectedIdRef.current) void refetchMessages(selectedIdRef.current);
                  void refetchConversations();
                }}
              />
            )}
            {selected.blocked && (
              <div role="status" className="border-b border-danger-soft bg-danger-tint px-4 py-2 text-xs text-danger-text">
                <b>Contacto bloqueado</b> · Motivo: {blockReasonLabel(selected.blocked.reason)}
                {selected.blocked.note ? ` — ${selected.blocked.note}` : ""}
                {selected.blocked.byName ? ` · por ${selected.blocked.byName}` : ""}
              </div>
            )}
            {reactError && (
              <div role="status" className="border-b border-danger-soft bg-danger-tint px-4 py-2 text-xs text-danger-text">
                {reactError}
              </div>
            )}
            <MessageThread
              messages={thread}
              agentNames={agentNames}
              agentPhotos={agentPhotos}
              channel={selected.channel}
              onReact={(messageId, emoji) => void react(messageId, emoji)}
            />
            {selected.blocked ? (
              <div className="border-t bg-background px-4 py-3 text-center text-xs text-text-3">
                Respuesta desactivada: el contacto está bloqueado en el CRM. Desbloquéalo para volver a escribirle.
              </div>
            ) : (
              <Composer
                conversation={selected}
                onSend={sendText}
                onSent={() => {
                  if (selectedIdRef.current)
                    void refetchMessages(selectedIdRef.current);
                  void refetchConversations();
                }}
              />
            )}
          </>
        ) : (
          <div className="thread-bg flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="font-serif text-[24px] italic leading-tight text-text-2">
              Elige una conversación para ver el hilo
            </p>
            <p className="kicker">Bandeja · tiempo real</p>
          </div>
        )}
      </section>

      {/* Velo del cajón de detalles (solo donde no caben tres columnas). */}
      {panelOpen && selected && (
        <button
          aria-label="Cerrar los detalles"
          tabIndex={-1}
          onClick={() => togglePanel(false)}
          className="fixed inset-0 z-30 bg-overlay xl:hidden"
        />
      )}

      <section
        className={cn(
          "shrink-0 overflow-hidden border-l transition-[width] duration-200",
          // Debajo de xl no hay ancho para una tercera columna: el panel se
          // vuelve un cajón que entra desde la derecha, encima del hilo.
          "max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:w-auto max-xl:bg-background max-xl:transition-transform",
          panelOpen && selected
            ? "w-[400px] max-xl:translate-x-0 max-xl:shadow-pop"
            : "w-0 border-l-0 max-xl:translate-x-full"
        )}
      >
        {selected && (
          <div className="h-full w-[400px] max-xl:w-[min(400px,92vw)]">
            <ContactPanel
              conversation={selected}
              agents={agents}
              teams={teams}
              refreshKey={detailRev}
              onPatchConversation={patchConversation}
              onTagsChanged={() => void refetchConversations()}
              onClose={() => togglePanel(false)}
            />
          </div>
        )}
      </section>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, AtSign, ClipboardList, FileText, LifeBuoy, MapPin, Package, Paperclip, Receipt, Search, Send, SquarePen, Users, X } from "lucide-react";
import { EmojiStickerPicker } from "@/components/team-chat/emoji-sticker-picker";
import { isBigEmoji, parseSticker, previewBody, stickerBody } from "@/lib/chat-emoji";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AlertDot } from "@/components/alert-dot";
import { useCanSee } from "@/components/permissions-provider";
import { useEvents } from "@/components/use-events";
import {
  CHAT_MAX_FILES,
  CHAT_MAX_REFS,
  CHAT_REF_LABEL,
  CHAT_REF_PAGE,
  SLASH_COMMANDS,
  TEAM_CHAT_MAX_LEN,
  findMentionContext,
  findSlashContext,
  mentionToken,
  type ChatRefCard,
  type ChatRefType,
  mentionOptions,
  type ChatMember,
  type MentionOption,
  type TeamChatMessage,
  type TeamChatRoom,
} from "@/lib/team-chat";
import { ContactAvatar } from "@/components/avatar";
import { cn, initials } from "@/lib/utils";

function timeLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }) +
        " " +
        d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Hoy";
  if (d.toDateString() === yesterday.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
}

/** Pinta las @menciones del texto en negrita; el resto queda tal cual. */
function renderBody(text: string) {
  return text.split(/(@[\p{L}\p{N}_.-]+)/gu).map((part, i) =>
    part.startsWith("@") && part.length > 1 ? (
      <span key={i} className="font-bold underline decoration-dotted underline-offset-2">
        {part}
      </span>
    ) : (
      part
    )
  );
}


const REF_ICON: Record<ChatRefType, typeof FileText> = { task: ClipboardList, ticket: LifeBuoy, invoice: FileText, receipt: Receipt, product: Package, location: MapPin };

/** Tarjeta de una referencia (Tarea, Ticket, Factura, Recibo) dentro de un mensaje. */
function RefCard({ card }: { card: ChatRefCard }) {
  const Icon = REF_ICON[card.type];
  const inner = (
    <>
      {card.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.imageUrl} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-md border object-cover" />
      ) : (
        <Icon className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.7} />
      )}
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-xs font-semibold uppercase tracking-wide text-text-3">{CHAT_REF_LABEL[card.type]}</span>
        <span className="block truncate text-[13px] font-medium text-foreground">{card.title}</span>
        {(card.subtitle || card.status) && (
          <span className="block truncate text-xs text-text-3">{[card.subtitle, card.status?.replace("_", " ")].filter(Boolean).join(" · ")}</span>
        )}
      </span>
    </>
  );
  const cls = "flex w-64 max-w-full items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-foreground shadow-sm";
  if (card.href && card.external) {
    return (
      <a href={card.href} target="_blank" rel="noopener noreferrer" className={cn(cls, "hover:bg-accent")} aria-label={`${CHAT_REF_LABEL[card.type]}: ${card.title}`}>
        {inner}
      </a>
    );
  }
  return card.href ? (
    <Link href={card.href} className={cn(cls, "hover:bg-accent")} aria-label={`${CHAT_REF_LABEL[card.type]}: ${card.title}`}>
      {inner}
    </Link>
  ) : (
    <div className={cn(cls, "opacity-70")}>{inner}</div>
  );
}

/** Panel «Usuarios del sistema»: foto, rol y estado en línea; tocar a alguien lo menciona. */
function MembersList({ members, selfId, onMention }: { members: ChatMember[]; selfId: string; onMention: (m: ChatMember) => void }) {
  const ordered = [...members].sort((a, b) => Number(Boolean(b.online)) - Number(Boolean(a.online)) || a.name.localeCompare(b.name, "es"));
  return (
    <ul aria-label="Usuarios del sistema" className="divide-y">
      {ordered.length === 0 && <li className="px-4 py-4 text-sm text-text-3">Cargando…</li>}
      {ordered.map((m) => (
        <li key={m.userId}>
          <button
            type="button"
            onClick={() => onMention(m)}
            disabled={m.userId === selfId}
            aria-label={m.userId === selfId ? `${m.name} (tú)` : `Mencionar a ${m.name}`}
            title={m.userId === selfId ? "Eres tú" : "Mencionar en el mensaje"}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors enabled:hover:bg-accent disabled:cursor-default"
          >
            <span className="relative">
              <ContactAvatar name={m.name} seed={m.userId} photoUrl={m.photoUrl} size="sm" />
              <span
                aria-label={m.online ? "En línea" : "Desconectado"}
                className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background", m.online ? "bg-success shadow-[0_0_6px_1px] shadow-success/60" : "bg-border-strong")}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">
                {m.name}
                {m.userId === selfId ? " (tú)" : ""}
              </span>
              <span className="block truncate text-xs text-text-3">
                {m.roleName ?? "Miembro"} · {m.online ? "en línea" : "desconectado"}
              </span>
            </span>
            {m.userId !== selfId && <AtSign className="h-3.5 w-3.5 shrink-0 text-text-3" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Sin acentos ni mayúsculas, para que «jose» encuentre a «José». */
function peopleMatch(name: string, q: string) {
  const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return fold(name).includes(fold(q.trim()));
}

/** Foto (o iniciales) de una persona con el puntito de «en línea». */
function PersonAvatar({ person, size = "sm" }: { person: ChatMember; size?: "sm" | "md" }) {
  return (
    <span className="relative shrink-0">
      <ContactAvatar name={person.name} seed={person.userId} photoUrl={person.photoUrl} size={size} />
      <span
        aria-label={person.online ? "En línea" : "Desconectado"}
        className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background", person.online ? "bg-success shadow-[0_0_6px_1px] shadow-success/60" : "bg-border-strong")}
      />
    </span>
  );
}

const fmtSize = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function TeamChatClient({ userId }: { userId: string }) {
  const [rooms, setRooms] = useState<TeamChatRoom[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<TeamChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Menú de @menciones: miembros del equipo abierto, posición del cursor y opción activa.
  const [members, setMembers] = useState<ChatMember[]>([]);
  const [caret, setCaret] = useState(0);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [mentionClosed, setMentionClosed] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  // Mensajes privados: lista de toda la gente de la empresa para abrir un chat 1 a 1.
  const [picking, setPicking] = useState(false);
  const [people, setPeople] = useState<ChatMember[] | null>(null);
  const [peopleQuery, setPeopleQuery] = useState("");
  // Referencias y archivos que se van a mandar con el mensaje.
  const [pendingRefs, setPendingRefs] = useState<{ type: ChatRefType; id: string; title: string }[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [picker, setPicker] = useState<{ type: ChatRefType; q: string; items: { id: string; title: string; subtitle: string | null; status: string | null }[] } | null>(null);
  const [refMenu, setRefMenu] = useState(false);
  const [slashIdx, setSlashIdx] = useState(0);
  const [slashClosed, setSlashClosed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const seesTasks = useCanSee(CHAT_REF_PAGE.task);
  const seesTickets = useCanSee(CHAT_REF_PAGE.ticket);
  const seesInvoicing = useCanSee(CHAT_REF_PAGE.invoice);
  const seesCatalog = useCanSee(CHAT_REF_PAGE.product);
  const canRef = (t: ChatRefType) =>
    t === "task" ? seesTasks : t === "ticket" ? seesTickets : t === "product" ? seesCatalog : t === "location" ? true : seesInvoicing;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selected;
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadRooms = useCallback(async () => {
    const res = await fetch("/api/team-chat").catch(() => null);
    if (!res?.ok) {
      setLoadFailed(true);
      return;
    }
    setLoadFailed(false);
    setRooms(((await res.json()) as { rooms: TeamChatRoom[] }).rooms);
  }, []);

  const loadMessages = useCallback(async (teamId: string) => {
    const res = await fetch(`/api/team-chat/${teamId}/messages`).catch(() => null);
    if (!res?.ok || selectedRef.current !== teamId) return;
    const data = (await res.json()) as { messages: TeamChatMessage[]; hasMore?: boolean };
    setMessages(data.messages);
    setHasMore(Boolean(data.hasMore));
  }, []);

  /** Historial paginado: trae los 50 mensajes anteriores al más viejo que se ve. */
  async function loadOlder() {
    const teamId = selectedRef.current;
    const oldest = messages[0];
    if (!teamId || !oldest || loadingMore) return;
    setLoadingMore(true);
    const res = await fetch(`/api/team-chat/${teamId}/messages?before=${encodeURIComponent(oldest.createdAt)}`).catch(() => null);
    setLoadingMore(false);
    if (!res?.ok || selectedRef.current !== teamId) return;
    const data = (await res.json()) as { messages: TeamChatMessage[]; hasMore?: boolean };
    setMessages((prev) => [...data.messages.filter((m) => !prev.some((p) => p.id === m.id)), ...prev]);
    setHasMore(Boolean(data.hasMore));
  }

  async function openPeople() {
    setPicking(true);
    setPeopleQuery("");
    const res = await fetch("/api/team-chat/people").catch(() => null);
    setPeople(res?.ok ? ((await res.json()) as { people: ChatMember[] }).people : []);
  }

  /** Abre (o crea) el mensaje privado con esa persona y lo deja seleccionado. */
  async function startDirect(person: ChatMember) {
    const res = await fetch("/api/team-chat/direct", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: person.userId }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("No se pudo abrir el mensaje privado. Intenta de nuevo.");
      return;
    }
    const { teamId } = (await res.json()) as { teamId: string };
    await loadRooms();
    setPicking(false);
    setSelected(teamId);
  }

  const markRead = useCallback(async (teamId: string) => {
    await fetch(`/api/team-chat/${teamId}/read`, { method: "POST" }).catch(() => null);
    // El contador del menú lateral se vuelve a calcular.
    window.dispatchEvent(new Event("team-chat:read"));
  }, []);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  // Al abrir un equipo: carga su historial y lo marca como leído.
  useEffect(() => {
    if (!selected) return;
    setMessages([]);
    setHasMore(false);
    setPendingRefs([]);
    setFiles([]);
    setPicker(null);
    setError(null);
    void loadMessages(selected).then(() => markRead(selected).then(loadRooms));
    setMembers([]);
    void fetch(`/api/team-chat/${selected}/members`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { members?: ChatMember[] } | null) => {
        if (selectedRef.current === selected) setMembers(b?.members ?? []);
      })
      .catch(() => undefined);
  }, [selected, loadMessages, markRead, loadRooms]);

  // Siempre al último mensaje.
  const lastId = messages[messages.length - 1]?.id;
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [lastId, selected]);

  useEvents({
    // El evento trae solo ids: el texto se pide a la API, que verifica el equipo.
    onTeamMessage: ({ teamId }) => {
      if (selectedRef.current === teamId) {
        void loadMessages(teamId).then(() => markRead(teamId).then(loadRooms));
      } else {
        void loadRooms();
      }
    },
    onReconnect: () => {
      void loadRooms();
      if (selectedRef.current) void loadMessages(selectedRef.current);
    },
  });

  // ¿Está escribiendo una @mención? Entonces se ofrecen los nombres del equipo.
  const mention = findMentionContext(draft, caret);
  const mentionQuery = mention?.query ?? null;
  useEffect(() => {
    setMentionIdx(0);
    setMentionClosed(false);
  }, [mentionQuery]);
  const options: MentionOption[] =
    mention && !mentionClosed ? mentionOptions(members, mention.query, userId) : [];

  function pickMention(opt: MentionOption) {
    if (!mention) return;
    const insert = `@${opt.token} `;
    const next = draft.slice(0, mention.start) + insert + draft.slice(caret);
    const pos = mention.start + insert.length;
    setDraft(next);
    setCaret(pos);
    // El cursor queda justo después de la mención, listo para seguir escribiendo.
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(pos, pos);
    });
  }


  // Comandos con «/» (/tarea, /ticket, /factura, /recibo): abren el selector de esa referencia.
  const slash = findSlashContext(draft, caret);
  const slashQuery = slash?.query ?? null;
  useEffect(() => {
    setSlashIdx(0);
    setSlashClosed(false);
  }, [slashQuery]);
  const slashOptions =
    slash && !slashClosed && !mention
      ? SLASH_COMMANDS.filter((c) => canRef(c.type) && c.cmd.startsWith(slash.query.toLowerCase()))
      : [];

  async function openPicker(type: ChatRefType, q = "") {
    setPicker({ type, q, items: [] });
    const res = await fetch(`/api/team-chat/refs?type=${type}&q=${encodeURIComponent(q)}`).catch(() => null);
    const data = res?.ok ? ((await res.json()) as { items: { id: string; title: string; subtitle: string | null; status: string | null }[] }) : { items: [] };
    setPicker((p) => (p && p.type === type ? { ...p, items: data.items } : p));
  }

  function pickSlash(cmd: (typeof SLASH_COMMANDS)[number]) {
    if (!slash) return;
    // El texto «/ti» se quita del mensaje y se abre el selector.
    const next = draft.slice(0, slash.start) + draft.slice(caret);
    setDraft(next);
    setCaret(slash.start);
    void openPicker(cmd.type);
  }

  function addRef(type: ChatRefType, item: { id: string; title: string }) {
    setPendingRefs((r) =>
      r.length >= CHAT_MAX_REFS || r.some((x) => x.type === type && x.id === item.id) ? r : [...r, { type, id: item.id, title: item.title }]
    );
    setPicker(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    const next = [...files, ...Array.from(list)];
    if (next.length > CHAT_MAX_FILES) setError(`Máximo ${CHAT_MAX_FILES} archivos por mensaje.`);
    setFiles(next.slice(0, CHAT_MAX_FILES));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  /** Desde el panel «Usuarios del sistema»: inserta @nombre en el cursor. */
  function mentionMember(m: ChatMember) {
    const token = `@${mentionToken(m, members)} `;
    const at = inputRef.current?.selectionStart ?? draft.length;
    const needsSpace = at > 0 && !/\s$/.test(draft.slice(0, at));
    const insert = (needsSpace ? " " : "") + token;
    const next = draft.slice(0, at) + insert + draft.slice(at);
    setDraft(next);
    const pos = at + insert.length;
    setCaret(pos);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(pos, pos);
    });
  }

  /** Inserta un emoji en el cursor del texto. */
  function insertEmoji(emoji: string) {
    const at = inputRef.current?.selectionStart ?? draft.length;
    const next = (draft.slice(0, at) + emoji + draft.slice(at)).slice(0, TEAM_CHAT_MAX_LEN);
    setDraft(next);
    const pos = Math.min(at + emoji.length, next.length);
    setCaret(pos);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(pos, pos);
    });
  }

  /** Un sticker se manda al instante como su propio mensaje (no toca lo que se está escribiendo). */
  async function sendSticker(id: string) {
    if (!selected || sending) return;
    setError(null);
    const res = await fetch(`/api/team-chat/${selected}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: stickerBody(id), refs: [] }),
    }).catch(() => null);
    if (!res?.ok) return setError("No se pudo mandar el sticker. Intenta de nuevo.");
    const { message } = (await res.json()) as { message: TeamChatMessage };
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    void loadRooms();
  }

  async function send() {
    const text = draft.trim();
    if ((!text && pendingRefs.length === 0 && files.length === 0) || !selected || sending) return;
    setSending(true);
    setError(null);
    const refs = pendingRefs.map(({ type, id }) => ({ type, id }));
    let res: Response | null;
    if (files.length > 0) {
      const form = new FormData();
      form.set("body", text);
      form.set("refs", JSON.stringify(refs));
      for (const f of files) form.append("files", f);
      res = await fetch(`/api/team-chat/${selected}/messages`, { method: "POST", body: form }).catch(() => null);
    } else {
      res = await fetch(`/api/team-chat/${selected}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: text, refs }),
      }).catch(() => null);
    }
    setSending(false);
    if (!res?.ok) {
      const b = await res?.json().catch(() => null);
      setError(b?.error?.message ?? "No se pudo mandar el mensaje. Intenta de nuevo.");
      return;
    }
    const { message } = (await res.json()) as { message: TeamChatMessage };
    setDraft("");
    setPendingRefs([]);
    setFiles([]);
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    void loadRooms();
  }

  const room = rooms?.find((r) => r.teamId === selected) ?? null;

  if (loadFailed && !rooms) {
    return (
      <div className="p-6 text-sm text-text-3">
        No se pudo cargar el chat de equipo.{" "}
        <button className="underline" onClick={() => void loadRooms()}>
          Reintentar
        </button>
      </div>
    );
  }
  if (!rooms) return <p className="p-6 text-sm text-text-3">Cargando…</p>;

  return (
    <div className="flex h-full min-h-0">
      {/* Lista de chats: en el teléfono ocupa todo el ancho hasta elegir uno. */}
      <aside
        className={cn(
          "w-full shrink-0 flex-col border-r bg-subtle sm:flex sm:w-72",
          selected ? "hidden" : "flex"
        )}
      >
        <header className="flex items-center justify-between gap-2 border-b px-4 py-3.5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold tracking-tight">{picking ? "Mensaje privado" : "Chat de equipo"}</h2>
            <p className="text-xs text-text-3">{picking ? "Elige a quién escribirle" : "Equipos y mensajes privados"}</p>
          </div>
          {picking ? (
            <button type="button" onClick={() => setPicking(false)} aria-label="Cerrar lista de personas" className="rounded-md p-1.5 text-text-3 hover:bg-accent">
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void openPeople()}
              aria-label="Nuevo mensaje privado"
              title="Nuevo mensaje privado"
              className="rounded-md border p-1.5 text-text-2 hover:bg-accent"
            >
              <SquarePen className="h-4 w-4" />
            </button>
          )}
        </header>
        {picking ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <label className="relative m-3 mb-1 block">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-text-3" />
              <input
                autoFocus
                aria-label="Buscar persona"
                value={peopleQuery}
                onChange={(e) => setPeopleQuery(e.target.value)}
                placeholder="Buscar por nombre…"
                className="w-full rounded-md border border-border-strong bg-background py-2 pl-8 pr-2.5 text-sm outline-none focus:border-brand"
              />
            </label>
            <ul aria-label="Personas de la empresa" className="min-h-0 flex-1 divide-y overflow-y-auto">
              {people === null && <li className="px-4 py-4 text-sm text-text-3">Cargando…</li>}
              {people?.length === 0 && <li className="px-4 py-4 text-sm text-text-3">No hay otras personas en tu empresa todavía.</li>}
              {(people ?? [])
                .filter((m) => peopleMatch(m.name, peopleQuery))
                .sort((a, b) => Number(Boolean(b.online)) - Number(Boolean(a.online)) || a.name.localeCompare(b.name, "es"))
                .map((m) => (
                  <li key={m.userId}>
                    <button type="button" onClick={() => void startDirect(m)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-accent">
                      <PersonAvatar person={m} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">{m.name}</span>
                        <span className="block truncate text-xs text-text-3">
                          {m.roleName ?? "Miembro"} · {m.online ? "en línea" : "desconectado"}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {rooms.length === 0 && (
              <li className="px-4 py-5 text-sm text-text-2">
                Aún no perteneces a ningún equipo. Escríbele a alguien con el botón de arriba, o pide al propietario que te agregue a uno en{" "}
                <Link href="/equipo/miembros" className="font-semibold text-brand underline">
                  Ajustes → Equipo
                </Link>
                .
              </li>
            )}
            {(["group", "direct"] as const).map((kind) => {
              const list = rooms.filter((r) => Boolean(r.direct) === (kind === "direct"));
              if (list.length === 0) return null;
              return (
                <li key={kind}>
                  <p className="border-b bg-background/60 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-text-3">
                    {kind === "group" ? "Equipos" : "Mensajes privados"}
                  </p>
                  <ul>
                    {list.map((r) => (
                      <li key={r.teamId}>
                        <button
                          onClick={() => setSelected(r.teamId)}
                          className={cn(
                            "flex w-full items-start gap-3 border-b px-4 py-3 text-left transition-colors hover:bg-accent",
                            r.teamId === selected && "bg-accent"
                          )}
                        >
                          {r.direct ? (
                            <span className="mt-0.5">
                              <PersonAvatar person={r.direct} size="md" />
                            </span>
                          ) : (
                            <span className="mt-0.5">
                              <ContactAvatar name={r.name} seed={r.teamId} photoUrl={r.photoUrl} size="md" />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13.5px] font-semibold">{r.name}</span>
                              {(r.unread > 0 || r.mentions > 0) && (
                                <span className="flex shrink-0 items-center gap-1.5">
                                  {r.mentions > 0 && <AlertDot label="Te mencionaron en este chat" />}
                                  {r.unread > 0 && (
                                    <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-brand-fg">
                                      {r.unread}
                                    </span>
                                  )}
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-text-3">
                              {r.last
                                ? `${r.direct ? "" : r.last.authorName ? r.last.authorName.split(" ")[0] + ": " : ""}${previewBody(r.last.body)}`
                                : r.direct
                                  ? "Sin mensajes todavía"
                                  : `${r.memberCount} ${r.memberCount === 1 ? "miembro" : "miembros"} · sin mensajes`}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      {/* Conversación */}
      <section className={cn("min-w-0 flex-1 flex-col", selected ? "flex" : "hidden sm:flex")}>
        {!room ? (
          <div className="flex flex-1 items-center justify-center text-sm text-text-3">
            Elige un equipo o una persona para ver su chat
          </div>
        ) : (
          <>
            <header className="flex items-center gap-3 border-b px-4 py-3">
              <button
                onClick={() => setSelected(null)}
                aria-label="Volver a mis chats"
                className="rounded-md p-1.5 text-text-3 hover:bg-accent sm:hidden"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              {room.direct ? <PersonAvatar person={room.direct} size="md" /> : <ContactAvatar name={room.name} seed={room.teamId} photoUrl={room.photoUrl} size="md" />}
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-[15px] font-bold tracking-tight">{room.name}</h3>
                <p className="text-xs text-text-3">
                  {room.direct
                    ? `${room.direct.roleName ?? "Miembro"} · ${room.direct.online ? "en línea" : "desconectado"} · mensaje privado`
                    : `${room.memberCount} ${room.memberCount === 1 ? "miembro" : "miembros"}`}
                </p>
              </div>
              {!room.direct && (
              <button
                type="button"
                onClick={() => setShowMembers((v) => !v)}
                aria-expanded={showMembers}
                aria-label="Usuarios del sistema"
                className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold text-text-2 hover:bg-accent lg:hidden"
              >
                <Users className="h-4 w-4" />
                Usuarios
              </button>
              )}
            </header>
            {showMembers && !room.direct && (
              <div className="border-b bg-subtle lg:hidden">
                <MembersList members={members} selfId={userId} onMention={(m) => { mentionMember(m); setShowMembers(false); }} />
              </div>
            )}

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-4">
              {hasMore && (
                <div className="flex justify-center pb-2">
                  <Button type="button" variant="outline" size="sm" disabled={loadingMore} onClick={() => void loadOlder()}>
                    {loadingMore ? "Cargando…" : "Cargar mensajes anteriores"}
                  </Button>
                </div>
              )}
              {messages.length === 0 && (
                <p className="py-10 text-center text-sm text-text-3">
                  Aún no hay mensajes. Escribe el primero abajo.
                </p>
              )}
              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const mine = m.authorUserId === userId;
                const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
                const grouped =
                  !newDay &&
                  prev?.authorUserId === m.authorUserId &&
                  new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
                return (
                  <div key={m.id}>
                    {newDay && (
                      <p className="my-3 text-center text-xs font-semibold uppercase tracking-wider text-text-3">
                        {dayLabel(m.createdAt)}
                      </p>
                    )}
                    <div className={cn("flex", mine ? "justify-end" : "justify-start", !grouped && "mt-3")}>
                      <div className={cn("max-w-[80%]", mine && "text-right")}>
                        {!grouped && (
                          <p className={cn("mb-0.5 flex items-center gap-1.5 text-xs text-text-3", mine && "justify-end")}>
                            <ContactAvatar name={m.authorName ?? "Ex miembro"} seed={m.authorUserId ?? m.id} photoUrl={m.authorPhotoUrl} size="xs" />
                            <span className="font-semibold text-text-2">
                              {mine ? "Tú" : (m.authorName ?? "Ex miembro")}
                            </span>
                            <span>· {timeLabel(m.createdAt)}</span>
                          </p>
                        )}
                        {m.body && parseSticker(m.body) && (
                          <div
                            className={cn(
                              "inline-flex flex-col items-center gap-1 rounded-2xl px-5 py-3 text-center",
                              parseSticker(m.body)!.bg
                            )}
                            role="img"
                            aria-label={`Sticker: ${parseSticker(m.body)!.text}`}
                          >
                            <span className="text-6xl leading-none">{parseSticker(m.body)!.emoji}</span>
                            <span className="text-sm font-bold">{parseSticker(m.body)!.text}</span>
                          </div>
                        )}
                        {m.body && !parseSticker(m.body) && isBigEmoji(m.body) && <p className="text-5xl leading-tight">{m.body.trim()}</p>}
                        {m.body && !parseSticker(m.body) && !isBigEmoji(m.body) && (
                          <p
                            className={cn(
                              "inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-[13.5px]",
                              mine ? "bg-brand text-brand-fg" : "bg-subtle",
                              // Si te nombran, el mensaje se resalta para que lo veas.
                              m.mentionedUserIds.includes(userId) && "ring-2 ring-danger/70"
                            )}
                          >
                            {renderBody(m.body)}
                          </p>
                        )}
                        {(m.attachments?.length ?? 0) > 0 && (
                          <div className={cn("mt-1 flex flex-wrap gap-2", mine && "justify-end")}>
                            {m.attachments!.map((a) =>
                              a.kind === "video" ? (
                                <video key={a.id} src={a.url} controls preload="metadata" aria-label={`Video ${a.name}`} className="max-h-60 max-w-full rounded-lg border bg-black" />
                              ) : a.kind === "image" ? (
                                <a key={a.id} href={a.url} target="_blank" rel="noreferrer" aria-label={`Imagen ${a.name}`}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={a.url} alt={a.name} loading="lazy" className="max-h-52 max-w-full rounded-lg border object-cover" />
                                </a>
                              ) : (
                                <a
                                  key={a.id}
                                  href={a.url}
                                  className="flex w-64 max-w-full items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-left text-foreground shadow-sm hover:bg-accent"
                                >
                                  <FileText className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.7} />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] font-medium">{a.name}</span>
                                    <span className="block text-xs text-text-3">{fmtSize(a.size)}</span>
                                  </span>
                                </a>
                              )
                            )}
                          </div>
                        )}
                        {(m.refs?.length ?? 0) > 0 && (
                          <div className={cn("mt-1 flex flex-wrap gap-2", mine && "justify-end")}>
                            {m.refs!.map((c) => (
                              <RefCard key={`${c.type}:${c.id}`} card={c} />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            <footer className="relative border-t p-3">
              {options.length > 0 && (
                <ul
                  role="listbox"
                  aria-label="Mencionar a"
                  className="absolute bottom-full left-3 z-10 mb-1 w-72 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-md border bg-background shadow-pop"
                >
                  {options.map((o, i) => (
                    <li key={o.key} role="option" aria-selected={i === mentionIdx}>
                      <button
                        type="button"
                        // mouseDown (no click): evita que el cuadro de texto pierda el foco.
                        onMouseDown={(e) => {
                          e.preventDefault();
                          pickMention(o);
                        }}
                        onMouseEnter={() => setMentionIdx(i)}
                        className={cn(
                          "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm",
                          i === mentionIdx ? "bg-accent" : "hover:bg-accent"
                        )}
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-text">
                          {o.key === "@todos" ? "@" : initials(o.label)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{o.label}</span>
                          {o.hint && <span className="block truncate text-xs text-text-3">{o.hint}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {slashOptions.length > 0 && (
                <ul
                  role="listbox"
                  aria-label="Comandos"
                  className="absolute bottom-full left-3 z-10 mb-1 w-72 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-md border bg-background shadow-pop"
                >
                  {slashOptions.map((c, i) => (
                    <li key={c.cmd} role="option" aria-selected={i === slashIdx}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          pickSlash(c);
                        }}
                        onMouseEnter={() => setSlashIdx(i)}
                        className={cn("flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm", i === slashIdx ? "bg-accent" : "hover:bg-accent")}
                      >
                        <span className="font-mono text-xs font-semibold text-brand-text">{c.label}</span>
                        <span className="text-xs text-text-3">{c.hint}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {picker && (
                <div role="dialog" aria-label={`Elegir ${CHAT_REF_LABEL[picker.type].toLowerCase()}`} className="absolute bottom-full left-3 z-10 mb-1 w-80 max-w-[calc(100%-1.5rem)] rounded-md border bg-background p-2 shadow-pop">
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="text-xs font-semibold text-text-2">Adjuntar {CHAT_REF_LABEL[picker.type].toLowerCase()}</p>
                    <button type="button" aria-label="Cerrar selector" onClick={() => setPicker(null)} className="rounded p-0.5 text-text-3 hover:bg-accent">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    autoFocus
                    aria-label="Buscar"
                    value={picker.q}
                    onChange={(e) => void openPicker(picker.type, e.target.value)}
                    placeholder="Buscar…"
                    className="mb-1.5 w-full rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none focus:border-brand"
                  />
                  <ul className="max-h-52 overflow-y-auto">
                    {picker.items.length === 0 && <li className="px-2 py-3 text-center text-xs text-text-3">Sin resultados</li>}
                    {picker.items.map((it) => (
                      <li key={it.id}>
                        <button type="button" onClick={() => addRef(picker.type, it)} className="flex w-full flex-col rounded px-2 py-1.5 text-left hover:bg-accent">
                          <span className="truncate text-sm font-medium">{it.title}</span>
                          {(it.subtitle || it.status) && <span className="truncate text-xs text-text-3">{[it.subtitle, it.status?.replace("_", " ")].filter(Boolean).join(" · ")}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(pendingRefs.length > 0 || files.length > 0) && (
                <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Se enviará con el mensaje">
                  {pendingRefs.map((r) => (
                    <span key={`${r.type}:${r.id}`} className="flex max-w-full items-center gap-1.5 rounded-full border bg-subtle py-0.5 pl-2.5 pr-1 text-xs">
                      <span className="font-semibold text-text-2">{CHAT_REF_LABEL[r.type]}</span>
                      <span className="truncate">{r.title}</span>
                      <button type="button" aria-label={`Quitar ${CHAT_REF_LABEL[r.type].toLowerCase()}`} onClick={() => setPendingRefs((x) => x.filter((y) => !(y.type === r.type && y.id === r.id)))} className="rounded-full p-0.5 hover:bg-accent">
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  {files.map((f, i) => (
                    <span key={`${f.name}-${i}`} className="flex max-w-full items-center gap-1.5 rounded-full border bg-subtle py-0.5 pl-2.5 pr-1 text-xs">
                      <Paperclip className="h-3 w-3" />
                      <span className="truncate">{f.name}</span>
                      <button type="button" aria-label={`Quitar archivo ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} className="rounded-full p-0.5 hover:bg-accent">
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {error && <p role="alert" className="mb-2 text-xs text-danger-text">{error}</p>}
              <div className="flex items-end gap-2">
                <input ref={fileInputRef} type="file" multiple hidden aria-label="Adjuntar archivos" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,application/pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.pptx" onChange={(e) => addFiles(e.target.files)} />
                <Button type="button" variant="outline" size="icon" aria-label="Adjuntar archivo, imagen o video" onClick={() => fileInputRef.current?.click()}>
                  <Paperclip className="h-4 w-4" />
                </Button>
                <div className="relative">
                  <Button type="button" variant="outline" size="icon" aria-label="Adjuntar referencia" aria-haspopup="menu" aria-expanded={refMenu} onClick={() => setRefMenu((v) => !v)}>
                    <ClipboardList className="h-4 w-4" />
                  </Button>
                  {refMenu && (
                    <ul role="menu" aria-label="Tipo de referencia" className="absolute bottom-full left-0 z-10 mb-1 w-44 overflow-hidden rounded-md border bg-background shadow-pop">
                      {SLASH_COMMANDS.filter((c) => canRef(c.type)).map((c) => (
                        <li key={c.cmd} role="none">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setRefMenu(false);
                              void openPicker(c.type);
                            }}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent"
                          >
                            {CHAT_REF_LABEL[c.type]}
                            <span className="font-mono text-xs text-text-3">{c.label}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <EmojiStickerPicker disabled={sending} onEmoji={insertEmoji} onSticker={(id) => void sendSticker(id)} />
                <Textarea
                  ref={inputRef}
                  value={draft}
                  maxLength={TEAM_CHAT_MAX_LEN}
                  rows={1}
                  placeholder={room?.direct ? `Escribe a ${room.name.split(" ")[0]}… (/ adjunta)` : "Escribe al equipo… (@ menciona, / adjunta)"}
                  className="max-h-40 min-h-[40px] resize-none"
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setCaret(e.target.selectionStart ?? e.target.value.length);
                  }}
                  onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
                  onKeyDown={(e) => {
                    // Menú de comandos «/»: mismas teclas que el de @.
                    if (slashOptions.length > 0 && !e.nativeEvent.isComposing) {
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const n = slashOptions.length;
                        setSlashIdx((i) => (e.key === "ArrowDown" ? (i + 1) % n : (i - 1 + n) % n));
                        return;
                      }
                      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                        e.preventDefault();
                        pickSlash(slashOptions[Math.min(slashIdx, slashOptions.length - 1)]!);
                        return;
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setSlashClosed(true);
                        return;
                      }
                    }
                    // Con el menú de @ abierto: flechas eligen, Enter/Tab inserta, Esc cierra.
                    if (options.length > 0 && !e.nativeEvent.isComposing) {
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const n = options.length;
                        setMentionIdx((i) => (e.key === "ArrowDown" ? (i + 1) % n : (i - 1 + n) % n));
                        return;
                      }
                      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                        e.preventDefault();
                        pickMention(options[Math.min(mentionIdx, options.length - 1)]!);
                        return;
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setMentionClosed(true);
                        return;
                      }
                    }
                    // Enter manda; Shift+Enter hace salto de línea.
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <Button onClick={() => void send()} disabled={sending || (draft.trim() === "" && pendingRefs.length === 0 && files.length === 0)} aria-label="Enviar mensaje">
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </footer>
          </>
        )}
      </section>

      {/* Usuarios del sistema (escritorio): foto, rol y estado en línea; tocar a alguien lo menciona. */}
      {room && !room.direct && (
        <aside className="hidden w-64 shrink-0 flex-col border-l bg-subtle lg:flex">
          <header className="border-b px-4 py-3.5">
            <h3 className="text-[15px] font-bold tracking-tight">Usuarios del sistema</h3>
            <p className="text-xs text-text-3">Toca a alguien para mencionarlo</p>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <MembersList members={members} selfId={userId} onMention={mentionMember} />
          </div>
        </aside>
      )}
    </div>
  );
}

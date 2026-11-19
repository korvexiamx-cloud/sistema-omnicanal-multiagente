"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AttachmentsEditor } from "@/components/agent/attachments-editor";
import { SaveIndicator, useAutosave } from "@/components/use-autosave";
import type { Attachment } from "@/lib/message-attachments";
import { GREETING_TITLE, greetingFromProfile } from "@/server/ai/greeting";
import {
  APPOINTMENT_FIXED_MESSAGES,
  FIXED_MESSAGES,
  NON_APPOINTMENT_FIXED_MESSAGES,
  mergeFixedGroup,
  parseCustomMessages,
  parseFixedAttachments,
  parseFixedMessages,
  validateRecognizable,
  type CustomMessage,
  type FixedAttachments,
  type FixedMessageId,
  type FixedMessages,
} from "@/lib/fixed-messages";

/**
 * Mensajes fijos (contraída por defecto): una sola lista de textos que se mandan tal cual. Arriba, como en
 * Conocimiento, el formulario «Nuevo mensaje» con su botón «Agregar»: el mensaje nuevo queda PRIMERO en la lista. Cada
 * uno se puede editar y eliminar; los que trae el negocio de fábrica (despedida, link de pago…) se editan igual y
 * además pueden volver al texto de siempre.
 *
 * Todo lo editado se guarda solo. Los dos grupos guardan POR SEPARADO (cada uno manda solo lo suyo): una pantalla
 * vieja abierta en otra pestaña no puede pisar los mensajes agregados al editar uno de fábrica, ni al revés.
 */

const newId = () => `cm_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const complete = (c: CustomMessage) => c.title.trim() !== "" && c.text.trim() !== "";

/**
 * El saludo de bienvenida es UN mensaje fijo con su propio campo (siempre visible, arriba): se guarda como un mensaje
 * propio con este id y este título, que el servidor reconoce como saludo (`GREETING_TITLE`). Un mensaje de título
 * «Saludo…» o «Saludos…» creado a mano antes también cuenta y se muestra aquí, no en la lista.
 */
const GREETING_ID = "cm_saludo";
const GREETING_LABEL = "Saludo para conversaciones nuevas";
const isGreeting = (c: CustomMessage) => c.id === GREETING_ID || GREETING_TITLE.test(c.title);

export function FixedMessagesCard() {
  const [values, setValues] = useState<FixedMessages | null>(null);
  // Adjuntos de los mensajes del sistema (por id): se guardan solos junto con los textos.
  const [fixedAtt, setFixedAtt] = useState<FixedAttachments>({});
  const [custom, setCustom] = useState<CustomMessage[] | null>(null);
  // Mensajes de fábrica que el negocio quitó de la lista (se restauran desde el aviso de abajo).
  const [hidden, setHidden] = useState<FixedMessageId[]>([]);
  // Formulario «Nuevo mensaje» (arriba): no se guarda hasta pulsar «Agregar».
  const [draft, setDraft] = useState<{ title: string; text: string }>({ title: "", text: "" });
  // Resultado visible del «Agregar mensaje» (antes solo aparecía un indicador al fondo de la tarjeta).
  const [addState, setAddState] = useState<{ kind: "saving" | "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/agent/profile").catch(() => null);
    if (!res?.ok) return;
    const p = (
      (await res.json()) as {
        profile?: {
          fixedMessages?: unknown;
          fixedAttachments?: unknown;
          customMessages?: unknown;
          hiddenFixed?: unknown;
          greeting?: string | null;
          rawPrompt?: string | null;
        };
      }
    ).profile;
    setHidden(
      Array.isArray(p?.hiddenFixed)
        ? (p.hiddenFixed.filter((x) => x === "farewell" || x === "payment_link_intro") as FixedMessageId[])
        : []
    );
    setValues(parseFixedMessages(p?.fixedMessages));
    setFixedAtt(parseFixedAttachments(p?.fixedAttachments));
    const list = parseCustomMessages(p?.customMessages);
    // Un negocio con el saludo heredado (dentro del prompt) lo ve aquí ya como su mensaje fijo: es el mismo texto que
    // el sistema ya usaba, así que no cambia nada hasta que lo edite.
    if (!list.some(isGreeting)) {
      const legacy = greetingFromProfile({ greeting: p?.greeting ?? null, rawPrompt: p?.rawPrompt ?? null });
      if (legacy) list.unshift({ id: GREETING_ID, title: GREETING_LABEL, text: legacy.slice(0, 1000) });
    }
    setCustom(list);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // Los de cita se editan en Negocio → Agenda: aquí no se muestran.
  const shown = FIXED_MESSAGES.filter((m) => !APPOINTMENT_FIXED_MESSAGES.includes(m.id));
  const visible = shown.filter((m) => !hidden.includes(m.id));
  const removed = shown.filter((m) => hidden.includes(m.id));
  const errors = values
    ? visible.map((m) => [m.id, validateRecognizable(m.id, values[m.id] ?? "")] as const).filter(([, e]) => e)
    : [];

  // Autoguardado de los mensajes del SISTEMA: solo `fixedMessages` y `fixedAttachments`. Mientras un texto no pase la
  // validación NO se guarda (queda el último válido) y el error se sigue mostrando en su fila.
  const lastValid = useRef<FixedMessages | null>(null);
  if (values && errors.length === 0) lastValid.current = values;
  const system = useAutosave({
    value: lastValid.current ? { texts: lastValid.current, attachments: fixedAtt, hidden } : null,
    ready: lastValid.current !== null,
    save: async (v) => {
      if (!v) return true;
      // Lo último guardado manda en los mensajes de cita (se editan en Agenda): aquí solo se manda lo propio.
      const cur = await fetch("/api/agent/profile").catch(() => null);
      if (!cur?.ok) return false;
      const p = ((await cur.json()) as { profile?: { fixedMessages?: unknown; fixedAttachments?: unknown } }).profile;
      const texts = mergeFixedGroup(parseFixedMessages(p?.fixedMessages), v.texts, NON_APPOINTMENT_FIXED_MESSAGES);
      const attachments = mergeFixedGroup(parseFixedAttachments(p?.fixedAttachments), v.attachments, NON_APPOINTMENT_FIXED_MESSAGES);
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fixedMessages: texts, fixedAttachments: attachments, hiddenFixed: v.hidden }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
  });

  // Autoguardado de los PROPIOS: solo `customMessages`, y solo los que ya tienen título y texto.
  const saved = custom ? custom.filter(complete) : null;
  const own = useAutosave({
    value: saved,
    ready: saved !== null,
    save: async (v) => {
      if (!v) return true;
      const res = await fetch("/api/agent/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customMessages: v }),
      }).catch(() => null);
      return Boolean(res?.ok);
    },
  });

  function setSystemAttachments(id: FixedMessageId, list: Attachment[]) {
    setFixedAtt((prev) => {
      const next = { ...prev };
      if (list.length > 0) next[id] = list;
      else delete next[id];
      return next;
    });
  }

  // Quitar uno de fábrica: sale de la lista, vuelve a su texto y el agente deja de mandarlo (se restaura abajo).
  function removeSystem(id: FixedMessageId) {
    setHidden((h) => (h.includes(id) ? h : [...h, id]));
    setValues((v) => (v ? { ...v, [id]: "" } : v));
    setSystemAttachments(id, []);
  }

  if (!values || !custom) return null;

  function changeCustom(next: CustomMessage) {
    setCustom((custom ?? []).map((x) => (x.id === next.id ? next : x)));
  }

  const list = custom ?? [];
  const greeting = list.find(isGreeting) ?? null;
  const others = list.filter((c) => !isGreeting(c));
  // El saludo vive en su propio campo: se crea con id y título fijos la primera vez que se escribe algo.
  function setGreeting(next: { text: string; attachments?: Attachment[] }) {
    const base: CustomMessage = greeting ?? { id: GREETING_ID, title: GREETING_LABEL, text: "" };
    const { attachments: _a, ...rest } = base;
    void _a;
    const item: CustomMessage = {
      ...rest,
      text: next.text,
      ...(next.attachments && next.attachments.length > 0 ? { attachments: next.attachments } : {}),
    };
    setCustom(greeting ? list.map((x) => (x === greeting ? item : x)) : [item, ...list]);
  }

  // El nuevo va PRIMERO: así se ve en cuanto se agrega, sin bajar hasta el final.
  async function addCustom() {
    const title = draft.title.trim();
    const text = draft.text.trim();
    if (!title || !text) return;
    const next = [{ id: newId(), title, text }, ...(custom ?? [])];
    setAddState({ kind: "saving", text: "Guardando…" });
    // Se guarda en el momento (no se espera al autoguardado) y, si el servidor lo rechaza, se dice por qué.
    const res = await fetch("/api/agent/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customMessages: next.filter(complete) }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = res ? await res.json().catch(() => null) : null;
      const why = (body as { error?: { message?: string } } | null)?.error?.message;
      setAddState({
        kind: "error",
        text: res ? `No se pudo guardar: ${why ?? "el servidor rechazó el mensaje"}. Tu texto sigue aquí.` : "No se pudo guardar: sin conexión. Tu texto sigue aquí.",
      });
      return;
    }
    setCustom(next);
    setDraft({ title: "", text: "" });
    setAddState({ kind: "ok", text: "Mensaje agregado y guardado." });
  }

  const status = system.status !== "idle" ? system.status : own.status;
  const retry = system.status !== "idle" ? system.retry : own.retry;

  return (
    <CollapsibleCard
      title="Mensajes fijos"
      description="Textos que se mandan tal cual, con sus adjuntos: agrega los tuyos arriba y edita con el lápiz los que ya hay (saludo, despedida, link de pago…). Los de citas están en Negocio → Agenda. Todo se guarda solo."
    >
      <div className="space-y-3">
        <div className="space-y-3 rounded-lg border p-3">
          <p className="text-sm font-medium">Nuevo mensaje</p>
          <Input
            placeholder="Cuándo se manda (p. ej. Ubicación de la sucursal)"
            maxLength={80}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
          <Textarea
            placeholder="El texto exacto que se manda"
            rows={3}
            maxLength={1000}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          />
          <Button
            type="button"
            size="sm"
            onClick={() => void addCustom()}
            disabled={!draft.title.trim() || !draft.text.trim() || addState?.kind === "saving"}
          >
            <Plus className="h-4 w-4" /> Agregar mensaje
          </Button>
          {(!draft.title.trim() || !draft.text.trim()) && (draft.title.trim() || draft.text.trim()) && (
            <p className="text-xs text-warning-text">Faltan los dos: el «cuándo se manda» y el texto.</p>
          )}
          {addState && (
            <p
              role="status"
              className={addState.kind === "error" ? "text-sm text-destructive" : "text-sm text-success-text"}
            >
              {addState.text}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Después de agregarlo puedes editarlo y ponerle imagen, video, PDF, enlace, producto, perfil o ubicación.
          </p>
        </div>

        <ul className="space-y-2">
          <MessageItem
            title={GREETING_LABEL}
            text={greeting?.text ?? ""}
            emptyText="Aún no tienes un saludo fijo: la IA saluda a su manera. Pulsa el lápiz para escribirlo."
            attachments={greeting?.attachments ?? []}
            hint="Cuando alguien escribe por primera vez con un «hola», el agente manda este texto tal cual, sin inventar."
            onSave={(v) => setGreeting({ text: v.text, attachments: v.attachments })}
            onDelete={greeting ? () => setCustom(list.filter((x) => x !== greeting)) : undefined}
          />
          {others.map((c) => (
            <MessageItem
              key={c.id}
              title={c.title}
              titleEditable
              text={c.text}
              attachments={c.attachments ?? []}
              onSave={(v) => {
                const { attachments: _drop, ...rest } = c;
                void _drop;
                changeCustom({
                  ...rest,
                  title: v.title,
                  text: v.text,
                  ...(v.attachments.length > 0 ? { attachments: v.attachments } : {}),
                });
              }}
              onDelete={() => setCustom(list.filter((x) => x.id !== c.id))}
            />
          ))}
          {visible.map((m) => (
            <MessageItem
              key={m.id}
              title={m.label}
              text={values[m.id]?.trim() ? (values[m.id] ?? "") : m.default}
              maxText={600}
              hint={`${m.hint}${m.variables.length > 0 ? ` Puedes usar: ${m.variables.map((v) => `{${v}}`).join(", ")}.` : ""}`}
              error={errors.find(([id]) => id === m.id)?.[1] ?? null}
              attachments={fixedAtt[m.id] ?? []}
              onSave={(v) => {
                setValues({ ...values, [m.id]: v.text === m.default ? "" : v.text });
                setSystemAttachments(m.id, v.attachments);
              }}
              onRestore={
                values[m.id]?.trim() && values[m.id] !== m.default ? () => setValues({ ...values, [m.id]: "" }) : undefined
              }
              onDelete={() => removeSystem(m.id)}
            />
          ))}
        </ul>

        {removed.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Quitados (el agente ya no los manda):{" "}
            {removed.map((m, i) => (
              <span key={m.id}>
                {i > 0 && ", "}
                {m.label}{" "}
                <button
                  type="button"
                  className="font-medium text-primary underline-offset-2 hover:underline"
                  onClick={() => setHidden((h) => h.filter((x) => x !== m.id))}
                >
                  Restaurar
                </button>
              </span>
            ))}
          </p>
        )}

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

/**
 * Un mensaje fijo, con el mismo formato que las entradas de Conocimiento: se ve el texto, el lápiz lo abre para editarlo
 * (Guardar / Cancelar) y la papelera lo quita. Los adjuntos se editan siempre a la vista y se aplican al momento.
 * Sirve igual al saludo, a los mensajes propios y a los del sistema (despedida, link de pago…).
 */
function MessageItem({
  title,
  titleEditable = false,
  text,
  emptyText,
  hint,
  error,
  maxText = 1000,
  attachments,
  onSave,
  onRestore,
  onDelete,
}: {
  title: string;
  /** Solo los mensajes propios dejan cambiar el «cuándo se manda». */
  titleEditable?: boolean;
  text: string;
  /** Lo que se ve mientras el mensaje no tiene texto. */
  emptyText?: string;
  hint?: string;
  error?: string | null;
  maxText?: number;
  attachments: Attachment[];
  onSave: (v: { title: string; text: string; attachments: Attachment[] }) => void;
  /** Si viene, ofrece «Volver al texto de siempre» (mensajes del sistema editados). */
  onRestore?: () => void;
  onDelete?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [dTitle, setDTitle] = useState(title);
  const [dText, setDText] = useState(text);
  const canSave = dText.trim() !== "" && (!titleEditable || dTitle.trim() !== "");

  function startEdit() {
    setDTitle(title);
    setDText(text);
    setEditing(true);
  }
  function save() {
    if (!canSave) return;
    onSave({ title: dTitle.trim(), text: dText.trim(), attachments });
    setEditing(false);
  }

  return (
    <li className="space-y-2 rounded-md border p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 text-sm">
          {editing ? (
            <div className="space-y-2">
              {titleEditable ? (
                <Input
                  placeholder="Cuándo se manda"
                  maxLength={80}
                  value={dTitle}
                  onChange={(e) => setDTitle(e.target.value)}
                />
              ) : (
                <p className="font-medium uppercase">{title}</p>
              )}
              <Textarea
                rows={3}
                maxLength={maxText}
                value={dText}
                placeholder="El texto exacto que se manda"
                onChange={(e) => setDText(e.target.value)}
              />
              {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
              {onRestore && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onRestore();
                    setEditing(false);
                  }}
                >
                  Volver al texto de siempre
                </Button>
              )}
            </div>
          ) : (
            <>
              <p className="font-medium">{title}</p>
              <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                {text.trim() ? text : (emptyText ?? "Sin texto")}
              </p>
              {error && <p className="mt-0.5 text-xs text-destructive">{error}</p>}
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {editing ? (
            <>
              <Button size="sm" onClick={save} disabled={!canSave}>
                Guardar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="icon" aria-label="Editar mensaje" onClick={startEdit}>
                <Pencil className="h-4 w-4" />
              </Button>
              {onDelete && (
                <Button variant="ghost" size="icon" aria-label="Eliminar mensaje" onClick={onDelete}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      <div className="border-t pt-2">
        <AttachmentsEditor value={attachments} onChange={(list) => onSave({ title, text, attachments: list })} />
      </div>
    </li>
  );
}

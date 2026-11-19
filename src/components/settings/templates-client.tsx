"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Info, Plus, RefreshCw } from "lucide-react";
import type { TemplateDto } from "@/lib/types";
import { countVariables, validateBodyVariables } from "@/lib/templates";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TemplateBubble } from "@/components/templates/template-bubble";

const STATUS_BADGE: Record<
  TemplateDto["status"],
  { label: string; variant: "secondary" | "warning" | "success" | "destructive" }
> = {
  draft: { label: "Borrador", variant: "secondary" },
  pending: { label: "Pendiente de Meta", variant: "warning" },
  approved: { label: "Aprobada", variant: "success" },
  rejected: { label: "Rechazada", variant: "destructive" },
};

type BusinessVerificationStatus =
  | "verified"
  | "pending"
  | "not_verified"
  | "rejected"
  | "expired"
  | "unknown";

type Tab = "aprobadas" | "en_proceso";

const TABS: { id: Tab; label: string }[] = [
  { id: "aprobadas", label: "Aprobadas" },
  { id: "en_proceso", label: "En proceso" },
];

export function TemplatesClient() {
  const [templates, setTemplates] = useState<TemplateDto[]>([]);
  const [businessVerificationStatus, setBusinessVerificationStatus] =
    useState<BusinessVerificationStatus>("unknown");
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("aprobadas");

  const refetch = useCallback(async () => {
    const res = await fetch("/api/templates").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as {
      templates: TemplateDto[];
      businessVerificationStatus?: BusinessVerificationStatus;
    };
    setTemplates(data.templates);
    setBusinessVerificationStatus(data.businessVerificationStatus ?? "unknown");
  }, []);

  /**
   * `silent`: sincronización automática al abrir la pantalla. Meta entrega
   * `message_template_status_update` al callback A NIVEL APP, que en modo
   * agencia no es el de esta instancia — sin este pull la plantilla se queda
   * "Pendiente de Meta" para siempre aunque ya esté aprobada.
   */
  const sync = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) {
        setSyncing(true);
        setSyncMsg(null);
      }
      const res = await fetch("/api/templates/sync", { method: "POST" }).catch(
        () => null
      );
      if (!silent) setSyncing(false);
      if (res?.ok) {
        const data = (await res.json()) as { updated: number };
        if (!silent) {
          setSyncMsg(
            data.updated > 0
              ? `${data.updated} plantilla(s) sincronizada(s)`
              : "Todo al día"
          );
        }
        if (!silent || data.updated > 0) void refetch();
      } else if (!silent) {
        // El auto-sync falla en silencio: la lista local ya se pintó.
        const data = (await res?.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setSyncMsg(data?.error?.message ?? "No se pudo sincronizar");
      }
    },
    [refetch]
  );

  useEffect(() => {
    void refetch().then(() => sync({ silent: true }));
  }, [refetch, sync]);

  const approvedCount = templates.filter((t) => t.status === "approved").length;
  const otherCount = templates.length - approvedCount;

  return (
    <div className="space-y-6">
      {businessVerificationStatus === "verified" ? (
        <div className="flex items-start gap-3 rounded-lg border border-success-soft bg-success-tint p-4 text-sm text-success-text">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Tu negocio está verificado</p>
            <p className="opacity-90">
              Puedes crear y usar plantillas de WhatsApp sin restricción.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-lg border border-warning-soft bg-warning-tint p-4 text-sm text-warning-text">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">
              {businessVerificationStatus === "unknown"
                ? "No se pudo confirmar la verificación de tu negocio con Meta"
                : "Solo los negocios verificados pueden tener plantillas"}
            </p>
            <p className="opacity-90">
              Meta solo permite crear y usar plantillas de WhatsApp a negocios con la verificación
              de empresa completada. Si tu negocio aún no está verificado, las plantillas no se
              aprobarán ni podrás reabrir conversaciones con la ventana de 24 h cerrada. Verifícalo
              en business.facebook.com → Configuración del negocio → Centro de seguridad.
            </p>
          </div>
        </div>
      )}

      <CollapsibleCard
        title="Plantillas"
        summary={`${approvedCount} aprobada(s) · ${otherCount} en proceso o rechazada(s)`}
      >
      <div className="flex items-start justify-end gap-4">
        <Button variant="outline" size="sm" disabled={syncing} onClick={() => void sync()}>
          <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
          Sincronizar
        </Button>
      </div>
      {syncMsg && <p className="text-xs text-muted-foreground">{syncMsg}</p>}

      <CreateForm onCreated={() => void refetch()} />

      {(() => {
        const approved = templates.filter((t) => t.status === "approved");
        const enProceso = templates.filter((t) => t.status !== "approved");
        const list = tab === "aprobadas" ? approved : enProceso;
        return (
          <div>
            <div className="flex gap-1 border-b" role="tablist" aria-label="Estado de las plantillas">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold uppercase transition-colors",
                    tab === t.id
                      ? "border-brand text-brand-text"
                      : "border-transparent text-text-2 hover:text-foreground"
                  )}
                >
                  {t.label}
                  <span className="ml-1.5 text-text-3">
                    ({t.id === "aprobadas" ? approved.length : enProceso.length})
                  </span>
                </button>
              ))}
            </div>

            <div className="space-y-2 pt-4">
              {list.map((t) => (
                <TemplateRow key={t.id} template={t} />
              ))}
              {list.length === 0 && tab === "aprobadas" && (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Todavía no tienes plantillas aprobadas por Meta.
                </p>
              )}
              {list.length === 0 && tab === "en_proceso" && (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Sin plantillas todavía.
                </p>
              )}
            </div>
          </div>
        );
      })()}
      </CollapsibleCard>
    </div>
  );
}

/** Fila colapsada de una plantilla: nombre y estado siempre visibles, el cuerpo al desplegar. */
function TemplateRow({ template: t }: { template: TemplateDto }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border bg-card">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left"
      >
        <p className="font-mono text-sm font-medium">
          {t.name}{" "}
          <span className="text-muted-foreground">
            ({t.language} · {t.category})
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant={STATUS_BADGE[t.status].variant}>
            {STATUS_BADGE[t.status].label}
          </Badge>
          <ChevronDown
            className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
      </button>
      {open && (
        <div className="space-y-3 border-t px-4 pb-4 pt-3">
          <TemplateBubble body={t.body} title="Así lo verá el cliente" caption={t.language} />
          {t.status === "rejected" && t.rejectionReason && (
            <p className="mt-2 text-xs text-destructive">
              Razón del rechazo: {t.rejectionReason}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Sugerencias del asistente: qué suele ir en una variable y un ejemplo realista. */
const QUICK_VARIABLES = [
  { label: "Nombre", example: "María" },
  { label: "Fecha", example: "25 de septiembre" },
  { label: "Hora", example: "4:00 p. m." },
  { label: "Monto", example: "1,200" },
  { label: "Plan", example: "Pro" },
] as const;

/** Burbuja de WhatsApp con las variables ya sustituidas por sus ejemplos. */
function TemplatePreview({
  body,
  examples,
  name,
  category,
}: {
  body: string;
  examples: Record<number, string>;
  name: string;
  category: string;
}) {
  return (
    <TemplateBubble
      body={body}
      examples={examples}
      caption={`${name.trim() || "nombre_de_plantilla"} · ${category}`}
    />
  );
}

function CreateForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [language, setLanguage] = useState("es_MX");
  const [category, setCategory] = useState<"UTILITY" | "MARKETING">("UTILITY");
  const [body, setBody] = useState("");
  const [examples, setExamples] = useState<Record<number, string>>({});
  const [labels, setLabels] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // Misma validación que el servidor: avisa antes de gastar una llamada a Meta.
  const bodyError = body.trim() ? validateBodyVariables(body) : null;
  const variableCount = countVariables(body);
  const missingExample = Array.from({ length: variableCount }, (_, i) => i + 1).some(
    (n) => !examples[n]?.trim()
  );

  /** Inserta la siguiente {{n}} donde está el cursor y le pone nombre/ejemplo. */
  function insertVariable(label?: string, example?: string) {
    const n = variableCount + 1;
    const token = `{{${n}}}`;
    const el = bodyRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
    if (label) setLabels((l) => ({ ...l, [n]: label }));
    if (example) setExamples((ex) => ({ ...ex, [n]: example }));
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + token.length;
      el?.setSelectionRange(pos, pos);
    });
  }

  async function create() {
    setSaving(true);
    setError(null);
    const list = Array.from({ length: variableCount }, (_, i) => examples[i + 1]?.trim() ?? "");
    const res = await fetch("/api/templates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name,
        language,
        category,
        body,
        ...(variableCount > 0 ? { examples: list } : {}),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo crear la plantilla");
      return;
    }
    setName("");
    setBody("");
    setExamples({});
    setLabels({});
    onCreated();
  }

  return (
    <CollapsibleCard
      title="Nueva plantilla"
      description="Escribe el mensaje y agrega variables con el asistente: cada una se reemplaza por un dato del cliente (nombre, fecha, monto…) al enviar. Se manda a aprobación de Meta al crearla."
    >
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="tpl-name">Nombre</Label>
            <Input
              id="tpl-name"
              placeholder="seguimiento_cotizacion"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tpl-lang">Idioma</Label>
            <select
              id="tpl-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="es_MX">es_MX</option>
              <option value="es">es</option>
              <option value="es_AR">es_AR</option>
              <option value="en_US">en_US</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tpl-cat">Categoría</Label>
            <select
              id="tpl-cat"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as "UTILITY" | "MARKETING")
              }
              className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="UTILITY">UTILITY (seguimiento)</option>
              <option value="MARKETING">MARKETING</option>
            </select>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-body">Cuerpo del mensaje</Label>
              <Textarea
                id="tpl-body"
                ref={bodyRef}
                rows={5}
                maxLength={1024}
                placeholder="Hola {{1}}, te confirmo tu sesión el {{2}} a las {{3}}."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <p className="text-right text-xs text-text-3">{body.length}/1024</p>
              {bodyError && <p className="text-xs text-destructive">{bodyError}</p>}
            </div>

            <div className="space-y-2 rounded-lg border bg-subtle p-3">
              <p className="text-xs font-semibold uppercase">Asistente de variables</p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_VARIABLES.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    // No robar el foco al cuadro de texto: si no, seguir escribiendo
                    // (o un espacio) volvería a pulsar el botón.
                    onMouseDown={(e) => e.preventDefault()}
                    disabled={variableCount >= 10}
                    onClick={() => insertVariable(q.label, q.example)}
                    className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-background px-2.5 py-1 text-xs font-semibold text-text-2 transition-colors hover:border-brand hover:text-brand-text disabled:opacity-50"
                  >
                    <Plus className="h-3 w-3" strokeWidth={2.2} />
                    {q.label}
                  </button>
                ))}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertVariable()}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-border-strong bg-background px-2.5 py-1 text-xs font-semibold text-text-2 transition-colors hover:border-brand hover:text-brand-text disabled:opacity-50"
                  disabled={variableCount >= 10}
                >
                  <Plus className="h-3 w-3" strokeWidth={2.2} />
                  Otra variable
                </button>
              </div>

              {variableCount > 0 && !bodyError && (
                <div className="space-y-2 pt-1">
                  {Array.from({ length: variableCount }, (_, i) => i + 1).map((n) => (
                    <div key={n} className="flex items-center gap-2">
                      <code className="w-12 shrink-0 rounded bg-brand-tint px-1.5 py-1 text-center text-xs text-brand-text">
                        {`{{${n}}}`}
                      </code>
                      <Input
                        aria-label={`Ejemplo para la variable ${n}`}
                        placeholder={
                          labels[n] ? `Ejemplo de ${labels[n].toLowerCase()}` : "Ejemplo, p. ej. María"
                        }
                        value={examples[n] ?? ""}
                        onChange={(e) =>
                          setExamples((ex) => ({ ...ex, [n]: e.target.value }))
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <TemplatePreview body={body} examples={examples} name={name} category={category} />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button
          disabled={
            saving || !name.trim() || !body.trim() || bodyError !== null || missingExample
          }
          onClick={() => void create()}
        >
          {saving ? "Enviando a Meta…" : "Crear y enviar a aprobación"}
        </Button>
        {missingExample && variableCount > 0 && !bodyError && (
          <p className="text-xs text-muted-foreground">
            Falta el ejemplo de alguna variable.
          </p>
        )}
    </CollapsibleCard>
  );
}

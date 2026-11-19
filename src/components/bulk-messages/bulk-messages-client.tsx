"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Megaphone, Users, X } from "lucide-react";
import type { BulkCampaignDto, BulkRecipientDto, ContactDto, TemplateDto } from "@/lib/types";
import { countVariables } from "@/lib/templates";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TemplateBubble } from "@/components/templates/template-bubble";
import { useEvents } from "@/components/use-events";

const STATUS_BADGE: Record<
  BulkCampaignDto["status"],
  { label: string; variant: "secondary" | "warning" | "success" | "destructive" }
> = {
  running: { label: "Enviando…", variant: "warning" },
  done: { label: "Terminada", variant: "success" },
  cancelled: { label: "Cancelada", variant: "secondary" },
};

const RECIPIENT_BADGE: Record<
  BulkRecipientDto["status"],
  { label: string; variant: "secondary" | "warning" | "success" | "destructive" }
> = {
  pending: { label: "En cola", variant: "secondary" },
  sent: { label: "Enviado", variant: "success" },
  skipped: { label: "Omitido", variant: "warning" },
  failed: { label: "Falló", variant: "destructive" },
};

type Stage = { id: string; name: string };

export function BulkMessagesClient() {
  const [templates, setTemplates] = useState<TemplateDto[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [campaigns, setCampaigns] = useState<BulkCampaignDto[]>([]);

  const refetchAll = useCallback(async () => {
    const [tplRes, boardRes, campRes] = await Promise.all([
      fetch("/api/templates").catch(() => null),
      fetch("/api/pipeline/board").catch(() => null),
      fetch("/api/bulk-messages").catch(() => null),
    ]);
    if (tplRes?.ok) {
      const data = (await tplRes.json()) as { templates: TemplateDto[] };
      setTemplates(data.templates.filter((t) => t.status === "approved"));
    }
    if (boardRes?.ok) {
      const data = (await boardRes.json()) as { stages: Stage[] };
      setStages(data.stages);
    }
    if (campRes?.ok) {
      const data = (await campRes.json()) as { campaigns: BulkCampaignDto[] };
      setCampaigns(data.campaigns);
    }
  }, []);

  useEffect(() => {
    void refetchAll();
  }, [refetchAll]);

  useEvents({ onBulkProgress: () => void refetchAll() });

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-lg border border-brand-tint bg-brand-tint/40 p-4 text-sm">
        <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" />
        <div>
          <p className="font-medium text-brand-text">Plantillas aprobadas, a quien ya te escribió</p>
        </div>
      </div>

      {templates.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          Sin plantillas aprobadas. Créalas en{" "}
          <a href="/negocio/plantillas" className="font-medium text-brand-text underline">
            Ajustes → Plantillas
          </a>
          .
        </p>
      ) : (
        <NewCampaignForm
          templates={templates}
          stages={stages}
          onCreated={() => void refetchAll()}
        />
      )}

      <CollapsibleCard title="Campañas" summary={String(campaigns.length)}>
        <div className="space-y-2">
          {campaigns.map((c) => (
            <CampaignRow key={c.id} campaign={c} onChanged={() => void refetchAll()} />
          ))}
          {campaigns.length === 0 && (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Sin campañas todavía.
            </p>
          )}
        </div>
      </CollapsibleCard>
    </div>
  );
}

function NewCampaignForm({
  templates,
  stages,
  onCreated,
}: {
  templates: TemplateDto[];
  stages: Stage[];
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [stageNames, setStageNames] = useState<Set<string>>(new Set());
  const [variables, setVariables] = useState<Record<number, string>>({});
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ContactDto[]>([]);
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const template = templates.find((t) => t.id === templateId) ?? null;
  const variableCount = template ? countVariables(template.body) : 0;

  useEffect(() => {
    if (!templateId && templates[0]) setTemplateId(templates[0].id);
  }, [templates, templateId]);

  useEffect(() => {
    const handle = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      const res = await fetch(`/api/contacts?q=${encodeURIComponent(query)}`).catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { contacts: ContactDto[] };
      setResults(data.contacts);
    }, 250);
    return () => clearTimeout(handle);
  }, [query]);

  function toggleStage(name: string) {
    setStageNames((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function addContact(c: ContactDto) {
    setPicked((prev) => new Map(prev).set(c.id, c.name));
    setQuery("");
    setResults([]);
  }

  function removeContact(id: string) {
    setPicked((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }

  const hasRecipients = stageNames.size > 0 || picked.size > 0;
  const missingVariable = Array.from({ length: variableCount }, (_, i) => i + 1).some(
    (n) => !variables[n]?.trim()
  );

  async function create() {
    setSaving(true);
    setError(null);
    const values = Array.from({ length: variableCount }, (_, i) => variables[i + 1]?.trim() ?? "");
    const res = await fetch("/api/bulk-messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name,
        templateId,
        stageNames: Array.from(stageNames),
        contactIds: Array.from(picked.keys()),
        ...(variableCount > 0 ? { variables: values } : {}),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo crear la campaña");
      return;
    }
    setName("");
    setStageNames(new Set());
    setPicked(new Map());
    setVariables({});
    onCreated();
  }

  return (
    <CollapsibleCard
      title="Nueva campaña"
      description="Plantilla y destinatarios."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="camp-name">Nombre de la campaña</Label>
          <Input
            id="camp-name"
            placeholder="Reactivación septiembre"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="camp-tpl">Plantilla</Label>
          <select
            id="camp-tpl"
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.language})
              </option>
            ))}
          </select>
        </div>
      </div>

      {template && (
        <TemplateBubble
          body={template.body}
          examples={variables}
          title="Así lo verá el cliente"
          caption={name.trim() || template.name}
        />
      )}

      {variableCount > 0 && (
        <div className="space-y-2 rounded-lg border bg-subtle p-3">
          <p className="text-xs font-semibold uppercase">Variables</p>
          {Array.from({ length: variableCount }, (_, i) => i + 1).map((n) => (
            <div key={n} className="flex items-center gap-2">
              <code className="w-12 shrink-0 rounded bg-brand-tint px-1.5 py-1 text-center text-xs text-brand-text">
                {`{{${n}}}`}
              </code>
              <Input
                aria-label={`Valor de la variable ${n}`}
                placeholder="Valor para esta variable"
                value={variables[n] ?? ""}
                onChange={(e) => setVariables((v) => ({ ...v, [n]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-2">
          <Label>Por etapa del pipeline</Label>
          <div className="flex flex-wrap gap-2">
            {stages.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleStage(s.name)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
                  stageNames.has(s.name)
                    ? "border-brand bg-brand-tint text-brand-text"
                    : "border-border-strong text-text-2 hover:border-brand"
                )}
              >
                {s.name}
              </button>
            ))}
            {stages.length === 0 && (
              <p className="text-xs text-muted-foreground">Sin etapas configuradas.</p>
            )}
          </div>
          <p className="text-xs text-text-3">
            Todos los contactos de la etapa.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="camp-search">Contactos a mano</Label>
          <div className="relative">
            <Input
              id="camp-search"
              placeholder="Busca por nombre o teléfono…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {results.length > 0 && (
              <div className="absolute z-10 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border bg-card shadow-pop">
                {results.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => addContact(c)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                  >
                    <Users className="h-3.5 w-3.5 text-text-3" />
                    <span className="font-medium">{c.name}</span>
                    <span className="text-text-3">{c.phone ?? "sin teléfono"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {picked.size > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {Array.from(picked.entries()).map(([id, contactName]) => (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-background px-2 py-1 text-xs font-medium"
                >
                  {contactName}
                  <button type="button" onClick={() => removeContact(id)} aria-label={`Quitar ${contactName}`}>
                    <X className="h-3 w-3 text-text-3 hover:text-foreground" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button
        disabled={saving || !name.trim() || !templateId || !hasRecipients || missingVariable}
        onClick={() => void create()}
      >
        {saving ? "Creando campaña…" : "Mandar campaña"}
      </Button>
    </CollapsibleCard>
  );
}

function CampaignRow({
  campaign: c,
  onChanged,
}: {
  campaign: BulkCampaignDto;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [recipients, setRecipients] = useState<BulkRecipientDto[] | null>(null);
  const [cancelling, setCancelling] = useState(false);

  async function loadDetail() {
    const res = await fetch(`/api/bulk-messages/${c.id}`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { recipients: BulkRecipientDto[] };
    setRecipients(data.recipients);
  }

  useEffect(() => {
    if (open) void loadDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, c.sent, c.failed, c.skipped]);

  async function cancel() {
    setCancelling(true);
    await fetch(`/api/bulk-messages/${c.id}/cancel`, { method: "POST" }).catch(() => null);
    setCancelling(false);
    onChanged();
  }

  const progress = c.total > 0 ? Math.round(((c.sent + c.failed + c.skipped) / c.total) * 100) : 0;

  return (
    <div className="rounded-lg border bg-card">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">
            {c.name} <span className="text-muted-foreground">· {c.templateName}</span>
          </p>
          <p className="mt-0.5 text-xs text-text-3">
            {c.sent} enviados · {c.skipped} omitidos · {c.failed} fallidos · {c.total} total
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant={STATUS_BADGE[c.status].variant}>{STATUS_BADGE[c.status].label}</Badge>
          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
        </div>
      </button>

      {c.status === "running" && (
        <div className="px-4 pb-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {open && (
        <div className="border-t px-4 pb-4 pt-3">
          {c.status === "running" && (
            <Button variant="outline" size="sm" disabled={cancelling} onClick={() => void cancel()}>
              {cancelling ? "Cancelando…" : "Cancelar campaña"}
            </Button>
          )}
          <div className="mt-3 space-y-1.5">
            {recipients?.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{r.contactName}</span>
                <div className="flex shrink-0 items-center gap-2">
                  {r.errorMessage && (
                    <span className="max-w-[220px] truncate text-xs text-text-3" title={r.errorMessage}>
                      {r.errorMessage}
                    </span>
                  )}
                  <Badge variant={RECIPIENT_BADGE[r.status].variant}>
                    {RECIPIENT_BADGE[r.status].label}
                  </Badge>
                </div>
              </div>
            ))}
            {recipients?.length === 0 && (
              <p className="text-sm text-muted-foreground">Sin destinatarios.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

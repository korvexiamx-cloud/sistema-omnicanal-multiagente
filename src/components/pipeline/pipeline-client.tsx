"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useCan } from "@/components/permissions-provider";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { MessageSquareText, Trophy, XCircle } from "lucide-react";
import type { LossReason, PriorityValue, StageDto } from "@/lib/types";
import { adjustTotals, summarizeOpen, type StageTotals } from "@/lib/pipeline-totals";
import { cn } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { formatTime } from "@/components/inbox/helpers";
import { LossReasonDialog } from "./loss-reason-dialog";
import { PriorityBadge } from "./priority-picker";
import { LeadDrawer } from "./lead-drawer";
import { stageColor } from "@/lib/stage-color";

export type BoardLead = {
  id: string;
  stageId: string;
  position: number;
  lastActivityAt: string | null;
  contact: { id: string; name: string; phone: string | null; photoUrl?: string | null };
  conversationId: string | null;
  amountCents: number | null;
  currency: string | null;
  priority: PriorityValue | null;
  /** Lo que el cliente quiere o compró (concepto del Catálogo); null si aún no hay historial. */
  concept: string | null;
  /** Último cobro del trato (solo si Pagos está activo y eres admin). */
  paymentStatus?: "created" | "paid" | null;
};

export function PipelineClient() {
  const canEditPipeline = useCan("pipeline_edit");
  const [stages, setStages] = useState<StageDto[]>([]);
  const [currency, setCurrency] = useState("MXN");
  const [leads, setLeads] = useState<BoardLead[]>([]);
  /** Totales por columna: vienen del servidor y se ajustan al instante al mover o editar. */
  const [totals, setTotals] = useState<StageTotals[]>([]);
  const [activeLead, setActiveLead] = useState<BoardLead | null>(null);
  /** Arrastre hacia una etapa perdida, esperando el motivo. */
  const [pendingLoss, setPendingLoss] = useState<{
    leadId: string;
    stageId: string;
    name: string;
  } | null>(null);
  /**
   * Trato abierto en el cajón. Se guarda el ID y no el objeto: así el cajón
   * lee siempre del tablero y refleja al instante lo que se cambie desde
   * dentro, en vez de enseñar una copia que envejece.
   */
  const [abiertoId, setAbiertoId] = useState<string | null>(null);
  const abierto = leads.find((l) => l.id === abiertoId) ?? null;

  // Agrupar y ordenar UNA vez por cambio de datos (antes se filtraba y ordenaba por columna en cada
  // render, y cada movimiento del arrastre re-renderiza el tablero). Con callbacks estables y `memo`,
  // arrastrar una tarjeta ya no vuelve a pintar todas las demás.
  const leadsByStage = useMemo(() => {
    const m = new Map<string, BoardLead[]>();
    for (const l of leads) {
      const list = m.get(l.stageId);
      if (list) list.push(l);
      else m.set(l.stageId, [l]);
    }
    for (const list of m.values()) list.sort((a, b) => a.position - b.position);
    return m;
  }, [leads]);
  const totalsByStage = useMemo(() => new Map(totals.map((t) => [t.stageId, t] as const)), [totals]);
  const openLead = useCallback((l: BoardLead) => setAbiertoId(l.id), []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const refetch = useCallback(async () => {
    const res = await fetch("/api/pipeline/board").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as {
      stages: StageDto[];
      leads: BoardLead[];
      currency?: string;
      totals?: StageTotals[];
    };
    if (data.currency) setCurrency(data.currency);
    if (data.totals) setTotals(data.totals);
    setStages(data.stages);
    setLeads(data.leads);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  function onDragStart(event: DragStartEvent) {
    const lead = leads.find((l) => l.id === event.active.id);
    setActiveLead(lead ?? null);
  }

  async function moverLead(
    leadId: string,
    overStage: string,
    loss?: { reason: LossReason; note: string }
  ) {
    // Al final de la columna: máximo + 1 (no la cantidad: con huecos tras sacar una tarjeta chocaría con otra).
    const position =
      leads.reduce((max, l) => (l.stageId === overStage && l.id !== leadId ? Math.max(max, l.position) : max), -1) + 1;
    const moving = leads.find((l) => l.id === leadId);
    if (moving && moving.stageId !== overStage) {
      setTotals((prev) =>
        adjustTotals(
          prev,
          { fromStageId: moving.stageId, toStageId: overStage, before: moving, after: moving },
          currency
        )
      );
    }
    // Optimista + persistencia
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, stageId: overStage, position } : l))
    );
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        stageId: overStage,
        position,
        ...(loss
          ? { lossReason: loss.reason, ...(loss.note ? { lossNote: loss.note } : {}) }
          : {}),
      }),
    }).catch(() => null);
    void refetch();
  }

  async function onDragEnd(event: DragEndEvent) {
    setActiveLead(null);
    // Rol de solo consulta: la tarjeta no se mueve (el servidor también lo rechaza).
    if (!canEditPipeline) return;
    const leadId = String(event.active.id);
    const overStage = event.over ? String(event.over.id) : null;
    if (!overStage) return;
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.stageId === overStage) return;

    // Perder un trato exige motivo. Se pregunta ANTES de mover: si el dueño
    // cancela, la tarjeta ni siquiera parpadea fuera de su columna.
    const destino = stages.find((s) => s.id === overStage);
    if (destino?.kind === "lost") {
      setPendingLoss({ leadId, stageId: overStage, name: lead.contact.name });
      return;
    }

    await moverLead(leadId, overStage);
  }

  /**
   * Cambiar de etapa desde el cajón. Entra por la MISMA puerta que el
   * arrastre: perder un trato exige motivo venga de donde venga, y duplicar
   * esa regla aquí sería tener dos sitios donde olvidarla.
   */
  function moverDesdeCajon(leadId: string, stageId: string) {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.stageId === stageId) return;
    const destino = stages.find((s) => s.id === stageId);
    if (destino?.kind === "lost") {
      setPendingLoss({ leadId, stageId, name: lead.contact.name });
      return;
    }
    void moverLead(leadId, stageId);
  }

  const openSummary = summarizeOpen(totals);

  return (
    <div className="flex h-full w-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <p className="text-xs text-text-3" aria-live="polite">
            Pipeline abierto:{" "}
            <span className="font-semibold tabular-nums text-foreground">
              {openSummary.deals} {openSummary.deals === 1 ? "persona" : "personas"}
            </span>
          </p>
        </div>
      </header>

      {/* El tablero se arrastra en horizontal; en el teléfono cada columna
          se detiene en su sitio (snap) para no quedar a medio camino. */}
      <div className="flex-1 snap-x snap-mandatory overflow-x-auto p-3 sm:snap-none sm:p-4">
        <DndContext
          sensors={sensors}
          onDragStart={onDragStart}
          onDragEnd={(e) => void onDragEnd(e)}
        >
          <div className="flex h-full gap-3">
            {stages.map((stage) => (
              <StageColumn
                key={stage.id}
                stage={stage}
                totals={totalsByStage.get(stage.id) ?? null}
                onOpen={openLead}
                leads={leadsByStage.get(stage.id) ?? EMPTY_LEADS}
              />
            ))}
          </div>
          <DragOverlay>
            {activeLead ? (
              <LeadCard lead={activeLead} overlay />
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>

      {/* Va ANTES que los diálogos: con el mismo z-index, el que se pinta
          después queda encima, y el motivo de pérdida debe tapar al cajón. */}
      {abierto && (
        <LeadDrawer
          lead={abierto}
          stages={stages}
          currency={currency}
          onClose={() => setAbiertoId(null)}
          onMoveStage={(stageId) => moverDesdeCajon(abierto.id, stageId)}
          onItemsChanged={() => void refetch()}
          onDelete={() => {
            const id = abierto.id;
            setAbiertoId(null);
            void fetch(`/api/pipeline/leads/${id}`, { method: "DELETE" })
              .catch(() => null)
              .then(() => refetch());
          }}
        />
      )}

      {pendingLoss && (
        <LossReasonDialog
          leadName={pendingLoss.name}
          onCancel={() => setPendingLoss(null)}
          onConfirm={(reason, note) => {
            const { leadId, stageId } = pendingLoss;
            setPendingLoss(null);
            void moverLead(leadId, stageId, { reason, note });
          }}
        />
      )}
    </div>
  );
}

const EMPTY_LEADS: BoardLead[] = [];

const StageColumn = memo(function StageColumn({
  stage,
  leads,
  totals,
  onOpen,
}: {
  stage: StageDto;
  leads: BoardLead[];
  /** Del servidor, ajustados al instante; null mientras carga. */
  totals: StageTotals | null;
  onOpen: (lead: BoardLead) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const count = totals ? totals.count : leads.length;
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex h-full min-w-[16rem] flex-1 snap-start flex-col rounded-lg border border-border-strong bg-subtle transition-[box-shadow,border-color]",
        isOver && "border-brand ring-[3px] ring-brand-soft"
      )}
    >
      <div className="px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[13.5px] font-bold tracking-tight">
          {stage.kind === "won" && <Trophy className="h-3.5 w-3.5 text-primary" />}
          {stage.kind === "lost" && (
            <XCircle className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: stageColor(stage.name, stage.kind) }}
          />
          <span className="min-w-0 truncate">{stage.name}</span>
        </span>
        {/* «5 personas»: el conteo sale del servidor y se ajusta al instante. */}
        <p className="mt-0.5 pl-3.5 text-xs tabular-nums text-text-3">
          {count} {count === 1 ? "persona" : "personas"}
        </p>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">
        {leads.map((lead) => (
          <DraggableLead
            key={lead.id}
            lead={lead}
            onOpen={onOpen}
          />
        ))}
      </div>
    </div>
  );
});

const DraggableLead = memo(function DraggableLead({
  lead,
  onOpen,
}: {
  lead: BoardLead;
  onOpen: (lead: BoardLead) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: lead.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      // Abrir y arrastrar conviven porque el sensor solo activa el arrastre a
      // los 6 px de movimiento: un clic quieto nunca llega a ser un arrastre.
      // Los controles de dentro de la tarjeta cortan la propagación, para que
      // tocar el enlace de la conversación no abra además el cajón.
      onClick={() => onOpen(lead)}
      // dnd-kit ya deja el nodo con `role="button"` y `tabIndex`, pero un div
      // no dispara `click` con el teclado: sin esto, el cajón sería alcanzable
      // solo con el ratón.
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(lead);
        }
      }}
      aria-label={`Abrir el trato de ${lead.contact.name}`}
      className={cn(isDragging && "opacity-40")}
    >
      <LeadCard lead={lead} />
    </div>
  );
});

const LeadCard = memo(function LeadCard({
  lead,
  overlay = false,
}: {
  lead: BoardLead;
  overlay?: boolean;
}) {
  return (
    <div
      className={cn(
        "cursor-grab rounded-md border border-border-strong bg-card p-3 shadow-sm transition-shadow hover:shadow-md",
        overlay && "rotate-2 shadow-pop"
      )}
    >
      <div className="flex items-center gap-2.5">
        <ContactAvatar name={lead.contact.name} seed={lead.contact.id} photoUrl={lead.contact.photoUrl} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold">{lead.contact.name}</p>
            {lead.priority && <PriorityBadge value={lead.priority} />}
          </div>
          {lead.paymentStatus && (
            <p
              className={cn(
                "text-xs font-semibold",
                lead.paymentStatus === "paid" ? "text-success-text" : "text-brand-text"
              )}
            >
              {lead.paymentStatus === "paid" ? "Cobro pagado" : "Cobro pendiente"}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {lead.lastActivityAt
              ? `Actividad: ${formatTime(lead.lastActivityAt)}`
              : "Sin actividad"}
          </p>
        </div>
        {lead.conversationId && (
          <Link
            href={`/comunicacion/bandeja?contact=${lead.contact.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            aria-label="Abrir conversación"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <MessageSquareText className="h-4 w-4" />
          </Link>
        )}
      </div>
      {lead.concept && (
        <p className="mt-1.5 truncate text-xs font-medium text-foreground" title={lead.concept}>
          {lead.concept}
        </p>
      )}
    </div>
  );
});

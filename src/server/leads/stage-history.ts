import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { LossReason, StageChangeSource } from "@/lib/types";
import { notifyDealWon } from "@/server/notify/events";
import { maybeAutoSendPaymentLink } from "@/server/payments/auto-send";
import { dispatchEvent } from "@/server/automations/webhook";

/**
 * La ÚNICA puerta que escribe `lead.stage_id`.
 *
 * Regla dura: mover un lead y registrar el movimiento son
 * la misma operación, en la misma transacción. Hoy hay cuatro caminos que
 * cambian de etapa (el dueño arrastra, el bot avanza, el agente in-process, la
 * reubicación al borrar una etapa); si cada uno copiara el "anota el evento",
 * el quinto que alguien agregue lo olvidaría. Y olvidarlo NO truena: solo hace
 * que las gráficas mientan meses después.
 *
 * Un unit test de vigilancia (`tests/unit/stage-history-guard.test.ts`) escanea
 * `src/` y falla si aparece una escritura de `stageId` fuera de este archivo.
 * No lo "arregles" moviendo el UPDATE a otro lado: es un guardarraíl.
 */

type LeadRow = typeof schema.lead.$inferSelect;

type MoveResult =
  | { ok: true; lead: LeadRow; changed: boolean }
  | {
      ok: false;
      reason: "lead_not_found" | "stage_not_found" | "loss_reason_required";
    };

type MoveInput = {
  organizationId: string;
  leadId: string;
  toStageId: string;
  /** Posición dentro de la columna destino. */
  position?: number;
  /** Quién lo movió; NULL cuando no fue una persona. */
  actorUserId?: string | null;
  source: StageChangeSource;
  /** Obligatorio al ENTRAR a una etapa perdida. */
  lossReason?: LossReason | null;
  lossNote?: string | null;
  /** Por defecto, ahora. */
  occurredAt?: Date;
  /**
   * Otros campos del lead que se escriben en el MISMO update. Existe para que
   * el PATCH del Pipeline no tenga que hacer dos viajes cuando el dueño mueve
   * la tarjeta y toca el monto en la misma acción.
   */
  extra?: Record<string, unknown>;
};

export async function moveLeadToStage(input: MoveInput): Promise<MoveResult> {
  const db = getDb();
  const occurredAt = input.occurredAt ?? new Date();

  // 016: se anota aquí dentro y se reporta a Meta DESPUÉS del commit. Una
  // llamada de red dentro de la transacción la mantendría abierta mientras
  // Meta piensa, y una conversión jamás vale una transacción larga.
  let toStageKind: "open" | "won" | "lost" | null = null;

  const result = await db.transaction(async (tx) => {
    const leadRows = await tx
      .select({ lead: schema.lead, stage: schema.pipelineStage })
      .from(schema.lead)
      .leftJoin(
        schema.pipelineStage,
        eq(schema.lead.stageId, schema.pipelineStage.id)
      )
      .where(
        scoped(
          schema.lead.organizationId,
          input.organizationId,
          eq(schema.lead.id, input.leadId)
        )
      )
      // Dos movimientos a la vez (el dueño arrastra mientras el agente avanza) se serializan: el segundo ve la etapa
      // que dejó el primero, y su evento sale «desde» la etapa correcta. `of` porque la etapa viene de un LEFT JOIN.
      .for("update", { of: schema.lead })
      .limit(1);

    const current = leadRows[0];
    if (!current) return { ok: false as const, reason: "lead_not_found" as const };

    const targetRows = await tx
      .select()
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          input.organizationId,
          eq(schema.pipelineStage.id, input.toStageId)
        )
      )
      .limit(1);

    const target = targetRows[0];
    if (!target) return { ok: false as const, reason: "stage_not_found" as const };

    const changed = current.lead.stageId !== target.id;
    toStageKind = target.kind;

    // El motivo se exige al ENTRAR a la etapa perdida. Reordenar una tarjeta
    // que ya estaba ahí no vuelve a preguntar.
    if (changed && target.kind === "lost" && !input.lossReason) {
      return { ok: false as const, reason: "loss_reason_required" as const };
    }

    // Sin posición pedida, un trato que CAMBIA de columna entra al final de ella (antes conservaba la que traía de
    // la columna anterior y aparecía en medio de la nueva).
    let position = input.position;
    if (position === undefined && changed) {
      const top = await tx
        .select({ max: sql<number | null>`max(${schema.lead.position})` })
        .from(schema.lead)
        .where(scoped(schema.lead.organizationId, input.organizationId, eq(schema.lead.stageId, target.id)));
      position = (top[0]?.max ?? -1) + 1;
    }

    const updated = await tx
      .update(schema.lead)
      .set({
        ...(input.extra ?? {}),
        stageId: target.id,
        ...(position !== undefined ? { position } : {}),
        updatedAt: new Date(),
      })
      .where(
        scoped(
          schema.lead.organizationId,
          input.organizationId,
          eq(schema.lead.id, input.leadId)
        )
      )
      .returning();

    const leadRow = updated[0];
    if (!leadRow) return { ok: false as const, reason: "lead_not_found" as const };

    if (changed) {
      await tx.insert(schema.leadStageEvent).values({
        id: newId("leadStageEvent"),
        organizationId: input.organizationId,
        leadId: leadRow.id,
        contactId: leadRow.contactId,
        fromStageId: current.stage?.id ?? null,
        fromStageName: current.stage?.name ?? null,
        toStageId: target.id,
        toStageName: target.name,
        toStageKind: target.kind,
        occurredAt,
        actorUserId: input.actorUserId ?? null,
        source: input.source,
        approximate: false,
        lossReason: target.kind === "lost" ? input.lossReason ?? null : null,
        lossNote: target.kind === "lost" ? input.lossNote ?? null : null,
      });
    }

    return { ok: true as const, lead: leadRow, changed };
  });

  // 016 — Atribución: si esta instancia la tiene encendida, entrar a la etapa
  // que el negocio marcó como "lead calificado" o a una etapa ganada se le
  // reporta a Meta. Best-effort y ya fuera de la transacción: un fallo aquí
  // jamás puede costar el movimiento del lead, que ya está en firme.
  if (result.ok && result.changed) {
    void dispatchEvent(input.organizationId, "lead.stage_changed", {
      leadId: result.lead.id,
      contactId: result.lead.contactId,
      toStageId: result.lead.stageId,
      toStageKind,
    });
  }
  if (result.ok && result.changed && toStageKind !== null) {
    // Pagos: igual de best-effort — un fallo aquí nunca deshace el movimiento
    // que ya está en firme.
    await maybeAutoSendPaymentLink({
      organizationId: input.organizationId,
      leadId: result.lead.id,
      contactId: result.lead.contactId,
      toStageId: result.lead.stageId,
    });
    // Aviso al equipo de un trato ganado (apagado de fábrica; mejor esfuerzo).
    if (toStageKind === "won") void notifyDealWon(input.organizationId, result.lead.id);
  }

  return result;
}

/**
 * Evento de nacimiento del lead. Sin él, el embudo no tendría de dónde arrancar
 * y "prospectos que entraron" no podría contarse desde la bitácora.
 *
 * Best-effort a propósito: quien lo llama viene de crear un lead (a veces desde
 * la ingesta de un mensaje de WhatsApp), y un fallo aquí jamás debe tumbar esa
 * ruta. El lead sin evento aparecería con su fecha de creación de todos modos.
 */
export async function recordLeadCreated(input: {
  organizationId: string;
  leadId: string;
  contactId: string;
  stageId: string;
  occurredAt?: Date;
  actorUserId?: string | null;
  source?: StageChangeSource;
}): Promise<void> {
  const db = getDb();
  const stage = await db
    .select({
      id: schema.pipelineStage.id,
      name: schema.pipelineStage.name,
      kind: schema.pipelineStage.kind,
    })
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        input.organizationId,
        eq(schema.pipelineStage.id, input.stageId)
      )
    )
    .limit(1);

  const s = stage[0];
  if (!s) return;

  await db.insert(schema.leadStageEvent).values({
    id: newId("leadStageEvent"),
    organizationId: input.organizationId,
    leadId: input.leadId,
    contactId: input.contactId,
    fromStageId: null,
    fromStageName: null,
    toStageId: s.id,
    toStageName: s.name,
    toStageKind: s.kind,
    occurredAt: input.occurredAt ?? new Date(),
    actorUserId: input.actorUserId ?? null,
    source: input.source ?? "sistema",
    approximate: false,
    // Un lead no puede nacer perdido: el CHECK de la base lo permitiría solo
    // con motivo, y aquí nunca hay uno que capturar.
    lossReason: null,
    lossNote: null,
  });
}


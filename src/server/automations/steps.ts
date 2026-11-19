import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { renderVars, type ActionStep, type TemplateVars } from "@/lib/automation-flows";
import { isFallbackContactName } from "@/lib/profile-lookup";
import { sendCatalogItemManually } from "@/server/catalog/manual-send";
import { publish } from "@/server/events/bus";
import { sendText } from "@/server/inbox/send";
import { shareLocation, shareProfile } from "@/server/inbox/share";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { notifyOwnerViaTelegram } from "@/server/notify/owner-telegram";
import { createTask } from "@/server/tasks/service";

/**
 * Ejecuta UN paso de una macro o un flujo, con las mismas funciones que usan la Bandeja, el pipeline y las tareas
 * (nada de caminos paralelos: lo que sale por aquí sale igual que si lo hiciera una persona).
 *
 * `actorUserId` = quien lanzó una macro; NULL en un flujo (el mensaje sale sin firma). Un fallo se lanza como `Error`
 * con un texto en español: el motor lo guarda en el historial y detiene la corrida.
 */

export type StepContext = {
  organizationId: string;
  contactId: string | null;
  conversationId: string | null;
  actorUserId: string | null;
  /** Se llena la primera vez que hace falta y se reutiliza entre pasos. */
  cache?: { owner?: string | null; vars?: Partial<TemplateVars> };
};

export class StepError extends Error {}

/** Lo que dice el paso al terminar bien (por ejemplo, «Ya estaba en esa etapa»). */
type StepOutcome = { note?: string };

function needConversation(ctx: StepContext): string {
  if (!ctx.conversationId) throw new StepError("Este paso necesita una conversación abierta con el contacto.");
  return ctx.conversationId;
}

function needContact(ctx: StepContext): string {
  if (!ctx.contactId) throw new StepError("Este paso necesita un contacto.");
  return ctx.contactId;
}

async function ownerUserId(ctx: StepContext): Promise<string | null> {
  if (ctx.cache?.owner !== undefined) return ctx.cache.owner;
  const row = (
    await getDb()
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, ctx.organizationId), eq(schema.member.role, "owner")))
      .limit(1)
  )[0];
  const id = row?.userId ?? null;
  ctx.cache = { ...ctx.cache, owner: id };
  return id;
}

async function isMember(organizationId: string, userId: string): Promise<boolean> {
  const row = (
    await getDb()
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId)))
      .limit(1)
  )[0];
  return Boolean(row);
}

/** Variables para `{nombre}`, `{negocio}`… del contacto y la conversación de ESTA corrida. */
async function loadVars(ctx: StepContext): Promise<Partial<TemplateVars>> {
  if (ctx.cache?.vars) return ctx.cache.vars;
  const db = getDb();
  const vars: Partial<TemplateVars> = {};

  const org = (
    await db.select({ name: schema.organization.name }).from(schema.organization).where(eq(schema.organization.id, ctx.organizationId)).limit(1)
  )[0];
  vars.negocio = org?.name ?? "";

  if (ctx.contactId) {
    const c = (
      await db
        .select({ name: schema.contact.name })
        .from(schema.contact)
        .where(scoped(schema.contact.organizationId, ctx.organizationId, eq(schema.contact.id, ctx.contactId)))
        .limit(1)
    )[0];
    // Un nombre de relleno («Contacto de Messenger», un teléfono) no se le dice al cliente: queda en blanco.
    const real = c && !isFallbackContactName(c.name) ? c.name.trim() : "";
    vars.nombre = real;
    vars.primer_nombre = real.split(/\s+/)[0] ?? "";

    const stage = (
      await db
        .select({ name: schema.pipelineStage.name })
        .from(schema.lead)
        .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
        .where(scoped(schema.lead.organizationId, ctx.organizationId, eq(schema.lead.contactId, ctx.contactId)))
        .limit(1)
    )[0];
    vars.etapa = stage?.name ?? "";
  }

  const assigned = ctx.conversationId
    ? (
        await db
          .select({ name: schema.user.name })
          .from(schema.conversation)
          .innerJoin(schema.user, eq(schema.user.id, schema.conversation.assignedUserId))
          .where(scoped(schema.conversation.organizationId, ctx.organizationId, eq(schema.conversation.id, ctx.conversationId)))
          .limit(1)
      )[0]
    : undefined;
  // Quien lanza una macro firma con su nombre aunque el chat aún no tenga dueño.
  if (assigned?.name) vars.asignado = assigned.name;
  else if (ctx.actorUserId) {
    const me = (await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, ctx.actorUserId)).limit(1))[0];
    vars.asignado = me?.name ?? "";
  } else vars.asignado = "";

  ctx.cache = { ...ctx.cache, vars };
  return vars;
}

function touchConversation(ctx: StepContext) {
  if (ctx.conversationId) {
    publish(ctx.organizationId, { type: "conversation.updated", data: { conversation: { id: ctx.conversationId } } });
  }
}

/** `wait` y `only_if` los resuelve el motor: aquí solo van las acciones. */
export async function executeStep(step: ActionStep, ctx: StepContext): Promise<StepOutcome> {
  const db = getDb();
  switch (step.type) {
    case "send_text": {
      const conversationId = needConversation(ctx);
      const text = renderVars(step.text, await loadVars(ctx));
      if (!text) throw new StepError("El mensaje quedó vacío.");
      await sendText({
        conversationId,
        organizationId: ctx.organizationId,
        text,
        sentByUserId: ctx.actorUserId,
        unsigned: !ctx.actorUserId,
      });
      return {};
    }

    case "send_catalog": {
      const conversationId = needConversation(ctx);
      const note = step.note ? renderVars(step.note, await loadVars(ctx)) : null;
      const r = await sendCatalogItemManually({
        conversationId,
        organizationId: ctx.organizationId,
        userId: ctx.actorUserId,
        itemId: step.itemId,
        note,
      });
      return { note: r.asText ? "Salió como texto (el artículo no tiene foto ni video)." : undefined };
    }

    case "send_location":
      await shareLocation({
        organizationId: ctx.organizationId,
        conversationId: needConversation(ctx),
        userId: ctx.actorUserId,
        locationId: step.locationId,
      });
      return {};

    case "send_profile":
      await shareProfile({
        organizationId: ctx.organizationId,
        conversationId: needConversation(ctx),
        userId: ctx.actorUserId,
        memberUserId: step.userId,
      });
      return {};

    case "add_tag":
    case "remove_tag": {
      const contactId = needContact(ctx);
      const tag = (
        await db
          .select({ id: schema.tag.id, name: schema.tag.name })
          .from(schema.tag)
          .where(scoped(schema.tag.organizationId, ctx.organizationId, eq(schema.tag.id, step.tagId)))
          .limit(1)
      )[0];
      if (!tag) throw new StepError("Esa etiqueta ya no existe.");
      if (step.type === "add_tag") {
        await db.insert(schema.contactTag).values({ contactId, tagId: tag.id }).onConflictDoNothing();
      } else {
        await db.delete(schema.contactTag).where(and(eq(schema.contactTag.contactId, contactId), eq(schema.contactTag.tagId, tag.id)));
      }
      touchConversation(ctx);
      return {};
    }

    case "move_stage": {
      const contactId = needContact(ctx);
      const lead = (
        await db
          .select({ id: schema.lead.id })
          .from(schema.lead)
          .where(scoped(schema.lead.organizationId, ctx.organizationId, eq(schema.lead.contactId, contactId)))
          .limit(1)
      )[0];
      if (!lead) throw new StepError("Este contacto aún no tiene un trato en el Pipeline.");
      const r = await moveLeadToStage({
        organizationId: ctx.organizationId,
        leadId: lead.id,
        toStageId: step.stageId,
        actorUserId: ctx.actorUserId,
        source: "sistema",
        // Una etapa «perdida» exige motivo: el de una automatización es siempre «otro».
        lossReason: "otro",
        lossNote: "Movido por una automatización",
      });
      if (!r.ok) {
        throw new StepError(
          r.reason === "stage_not_found" ? "Esa etapa ya no existe." : "No se pudo mover el trato de etapa."
        );
      }
      touchConversation(ctx);
      return { note: r.changed ? undefined : "El trato ya estaba en esa etapa." };
    }

    case "assign": {
      const conversationId = needConversation(ctx);
      const userId = step.userId.trim() || null;
      if (userId && !(await isMember(ctx.organizationId, userId))) throw new StepError("Esa persona ya no es del equipo.");
      await db
        .update(schema.conversation)
        .set({ assignedUserId: userId })
        .where(scoped(schema.conversation.organizationId, ctx.organizationId, eq(schema.conversation.id, conversationId)));
      touchConversation(ctx);
      return {};
    }

    case "set_ai": {
      const conversationId = needConversation(ctx);
      await db
        .update(schema.conversation)
        .set({ aiEnabled: step.enabled })
        .where(scoped(schema.conversation.organizationId, ctx.organizationId, eq(schema.conversation.id, conversationId)));
      touchConversation(ctx);
      return {};
    }

    case "create_task": {
      const vars = await loadVars(ctx);
      const title = renderVars(step.title, vars) || "Seguimiento";
      let assignee: string | null = null;
      if (step.assignTo === "conversation") {
        const conv = ctx.conversationId
          ? (
              await db
                .select({ assigned: schema.conversation.assignedUserId })
                .from(schema.conversation)
                .where(scoped(schema.conversation.organizationId, ctx.organizationId, eq(schema.conversation.id, ctx.conversationId)))
                .limit(1)
            )[0]
          : undefined;
        assignee = conv?.assigned ?? null;
      } else if (step.assignTo) {
        if (!(await isMember(ctx.organizationId, step.assignTo))) throw new StepError("Esa persona ya no es del equipo.");
        assignee = step.assignTo;
      }
      const createdBy = ctx.actorUserId ?? (await ownerUserId(ctx));
      if (!createdBy) throw new StepError("No se encontró a quién registrar la tarea.");
      const task = await createTask({
        organizationId: ctx.organizationId,
        contactId: ctx.contactId,
        conversationId: ctx.conversationId,
        title,
        dueDate: step.dueInHours !== undefined ? new Date(Date.now() + step.dueInHours * 3_600_000) : null,
        priority: step.priority,
        assignedToUserId: assignee,
        createdByUserId: createdBy,
      });
      if (!task) throw new StepError("No se pudo crear la tarea.");
      return {};
    }

    case "notify_owner": {
      const text = renderVars(step.text, await loadVars(ctx));
      const sent = await notifyOwnerViaTelegram(ctx.organizationId, `🔔 ${text}`);
      return {
        note: sent ? undefined : "No se pudo avisar por Telegram (revisa que el bot esté conectado y tu ID esté en tu perfil).",
      };
    }

    case "wait":
    case "only_if":
      throw new StepError("Paso no ejecutable aquí.");
  }
}

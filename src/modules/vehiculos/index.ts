import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { createTask } from "@/server/tasks/service";
import type { ModuleDef } from "@/modules/types";

/**
 * Módulo «vehiculos» (autos). Piloto del patrón de módulos.
 * Al mover un lead a una etapa de prueba de manejo, crea la tarea «Preparar unidad» para el equipo.
 * El nombre de la etapa lo decide el negocio en su Pipeline; aquí solo se reconoce por su texto.
 */

const ETAPA_PRUEBA = /prueba\s+de\s+manejo|test\s*drive/i;

export function esEtapaDePrueba(nombre: string | null | undefined): boolean {
  return !!nombre && ETAPA_PRUEBA.test(nombre);
}

async function ownerUserId(organizationId: string): Promise<string | null> {
  const row = (
    await getDb()
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.role, "owner")))
      .limit(1)
  )[0];
  return row?.userId ?? null;
}

export const vehiculos: ModuleDef = {
  id: "vehiculos",
  label: "Autos",
  description: "Agencias y lotes de autos: prepara la unidad cuando un prospecto pasa a prueba de manejo.",
  on: {
    "lead.stage_changed": async ({ organizationId, data }) => {
      const d = data as { leadId?: string; contactId?: string; toStageId?: string } | null;
      if (!d?.leadId || !d.toStageId) return;
      const stage = (
        await getDb()
          .select({ name: schema.pipelineStage.name })
          .from(schema.pipelineStage)
          .where(and(eq(schema.pipelineStage.id, d.toStageId), eq(schema.pipelineStage.organizationId, organizationId)))
          .limit(1)
      )[0];
      if (!esEtapaDePrueba(stage?.name)) return;
      const createdBy = await ownerUserId(organizationId);
      if (!createdBy) return;
      await createTask({
        organizationId,
        contactId: d.contactId ?? null,
        leadId: d.leadId,
        title: "Preparar unidad para prueba de manejo",
        description: "El prospecto pasó a prueba de manejo: confirma la unidad, combustible, documentos y horario.",
        dueDate: new Date(Date.now() + 24 * 3_600_000),
        priority: "alta",
        createdByUserId: createdBy,
      });
    },
  },
};

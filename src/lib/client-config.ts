import { z } from "zod";

/**
 * Modo clientes: lo que el agente puede darle a un CLIENTE (un contacto que el negocio ya reconoce como tal) y que no le
 * daría a alguien que no lo es. Misma idea que el modo staff (`lib/staff-config.ts`): casillas, sin escribir un prompt.
 *
 * PRIMER PASO: aquí solo vive la configuración (qué consulta, cómo se reconoce a un cliente, información extra). Nada
 * de esto llega todavía al pipeline del agente: está APAGADO de fábrica (`enabled: false`) y nadie lo lee.
 *
 * Módulo puro (sin BD ni red): lo usarán el pipeline, la API, la pantalla y las pruebas. Es igual para todo giro.
 */

export type ClientTopicId =
  | "mis_citas"
  | "mi_tarjeta"
  | "mis_pagos_pendientes"
  | "mis_recibos"
  | "mi_historial"
  | "servicios";

export type ClientTopicDef = {
  id: ClientTopicId;
  label: string;
  hint: string;
};

/** Consultas de SOLO LECTURA sobre los datos del propio cliente (nunca de otras personas). */
export const CLIENT_TOPICS: ClientTopicDef[] = [
  { id: "mis_citas", label: "Sus citas próximas", hint: "Las citas agendadas del cliente que pregunta." },
  { id: "mi_tarjeta", label: "Su tarjeta de cliente frecuente", hint: "Cuántos sellos lleva y qué premio sigue." },
  { id: "mis_pagos_pendientes", label: "Sus pagos pendientes", hint: "Links de cobro enviados que todavía no paga." },
  { id: "mis_recibos", label: "Sus recibos y facturas", hint: "Los últimos recibos y facturas emitidos a su nombre." },
  { id: "mi_historial", label: "Su historial de servicios o compras", hint: "Lo que ya contrató o compró." },
  { id: "servicios", label: "Servicios y catálogo", hint: "Lo que ofrece el negocio, con su precio." },
];

const topicIds = CLIENT_TOPICS.map((t) => t.id) as [ClientTopicId, ...ClientTopicId[]];

const clientTopicConfigSchema = z.object({
  enabled: z.boolean().default(true),
});

export const MAX_CLIENT_TAGS = 50;
export const CLIENT_EXTRA_INFO_MAX = 3000;
export const CLIENT_SUPPORT_PROMPT_MAX = 6000;

export const clientConfigSchema = z.object({
  /** Interruptor del modo POR AGENTE. Apagado de fábrica: nada cambia hasta que el negocio lo enciende. */
  enabled: z.boolean().default(false),
  /**
   * Prompt de SOPORTE: lo que el agente sigue en lugar del prompt normal cuando la persona ya se verificó con su ID.
   * Vacío = el modo no hace nada (el agente sigue como siempre).
   */
  supportPrompt: z.string().max(CLIENT_SUPPORT_PROMPT_MAX).default(""),
  /** Reconocer por etapa o etiquetas (el pipeline todavía no lo lee). Lo que SÍ se usa son los clientes registrados con su ID por canal (`agent_client`). */
  recognize: z
    .object({
      /** El contacto está en una etapa de tipo «ganada» del pipeline (CLIENTE). */
      wonStage: z.boolean().default(false),
      /** El contacto trae alguna de estas etiquetas (ids de `tag`). */
      tagIds: z.array(z.string().min(1).max(100)).max(MAX_CLIENT_TAGS).default([]),
    })
    .default({ wonStage: false, tagIds: [] }),
  topics: z.record(z.enum(topicIds), clientTopicConfigSchema).default({}),
  /** Información que SOLO se le da a un cliente (promociones, condiciones, un contacto directo…). Texto libre. */
  extraInfo: z.string().max(CLIENT_EXTRA_INFO_MAX).default(""),
});

export type ClientConfig = z.infer<typeof clientConfigSchema>;

export const DEFAULT_CLIENT_CONFIG: ClientConfig = {
  enabled: false,
  supportPrompt: "",
  recognize: { wonStage: false, tagIds: [] },
  topics: {},
  extraInfo: "",
};

/** Normaliza lo guardado (o null) a una configuración completa y segura. */
export function parseClientConfig(raw: unknown): ClientConfig {
  const r = clientConfigSchema.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_CLIENT_CONFIG;
}

export function clientTopicEnabled(config: ClientConfig, id: ClientTopicId): boolean {
  return config.topics[id]?.enabled ?? true;
}

/** ¿Hay alguna forma de reconocer a un cliente? Sin ninguna regla encendida el modo no puede identificar a nadie. */
export function canRecognizeClients(config: ClientConfig): boolean {
  return config.recognize.wonStage || config.recognize.tagIds.length > 0;
}

/**
 * ¿Es cliente este contacto? Regla pura para el siguiente paso: recibe lo que ya sabe el sistema del contacto (el tipo de
 * su etapa y sus etiquetas). Apagado o sin reglas: nunca es cliente.
 */
export function isClientContact(
  config: ClientConfig,
  who: { stageKind?: "open" | "won" | "lost" | null; tagIds?: readonly string[] }
): boolean {
  if (!config.enabled) return false;
  if (config.recognize.wonStage && who.stageKind === "won") return true;
  const mine = new Set(who.tagIds ?? []);
  return config.recognize.tagIds.some((id) => mine.has(id));
}

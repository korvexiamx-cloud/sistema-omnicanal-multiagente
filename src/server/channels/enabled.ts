import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { getDb, schema } from "@/lib/db";
import { isChannel, type Channel } from "@/lib/channels";

/**
 * 014 — Qué canales están encendidos en esta instancia.
 *
 * El código de todos los canales viaja siempre en main; lo que decide si
 * existen para el usuario es la variable `CHANNELS`. Una instalación normal
 * (`CHANNELS=whatsapp`, el default) no ve Instagram por ningún lado: ni
 * pantalla, ni webhook, ni variables que llenar.
 *
 * Se hace así, y no con una rama por feature, porque una rama tiene que
 * mantenerse compatible con main Y con las demás ramas opcionales, y su
 * cadena de migraciones diverge sin arreglo posible. Con la bandera hay UNA
 * cadena de migraciones para todo el mundo y los conflictos los resuelve el
 * autor una vez, no cada usuario en cada actualización.
 *
 * La migración se aplica siempre: una columna con default y una tabla vacía
 * son inertes, y a cambio todas las instancias tienen la misma estructura.
 */

/** WhatsApp no se puede apagar: es el canal por el que existe el producto. */
const ALWAYS_ON: Channel = "whatsapp";

export function parseChannels(raw: string | undefined): Set<Channel> {
  const enabled = new Set<Channel>([ALWAYS_ON]);
  for (const part of (raw ?? "").split(",")) {
    const name = part.trim().toLowerCase();
    // Cualquier canal del catalogo, no una lista escrita a mano aqui: el
    // canal siguiente solo tiene que existir en lib/channels.ts.
    if (isChannel(name)) enabled.add(name);
  }
  return enabled;
}

export function enabledChannels(): Set<Channel> {
  return parseChannels(getEnv().CHANNELS);
}

export function isChannelEnabled(channel: Channel): boolean {
  return enabledChannels().has(channel);
}

/**
 * Canales que ESTA organización puede usar — el súper-admin de instancia
 * decide esto por cliente (Ajustes → Clientes), como un subconjunto de lo
 * que la instancia tiene encendido con `CHANNELS`. Sin elección propia
 * (`enabledChannels` NULL en la fila), hereda todos los de la instancia —
 * así una organización nunca pierde un canal por accidente al agregar este
 * control, y una instancia de un solo negocio no tiene que tocar nada.
 */
export async function getOrgEnabledChannels(organizationId: string): Promise<Set<Channel>> {
  const db = getDb();
  const rows = await db
    .select({
      enabledChannels: schema.organization.enabledChannels,
      whatsappEnabled: schema.organization.whatsappEnabled,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const channels = resolveOrgChannels(enabledChannels(), rows[0]?.enabledChannels ?? null);
  // El súper-admin puede apagar WhatsApp para un cliente (casilla «WhatsApp»
  // en el administrador): sin él no hay contador ni marca de WhatsApp.
  if (rows[0]?.whatsappEnabled === false) channels.delete("whatsapp");
  return channels;
}

/** Pura, sin BD: la regla de herencia + intersección con lo que enciende la instancia. */
export function resolveOrgChannels(
  instance: Set<Channel>,
  choice: string[] | null
): Set<Channel> {
  if (!choice) return instance;

  const chosen = new Set<Channel>([ALWAYS_ON]);
  for (const name of choice) {
    if (isChannel(name)) chosen.add(name);
  }
  // Intersección: la elección del cliente nunca puede prender un canal que
  // el operador de la instancia ya apagó globalmente.
  return new Set([...chosen].filter((c) => instance.has(c)));
}

export async function isChannelEnabledForOrg(
  organizationId: string,
  channel: Channel
): Promise<boolean> {
  return (await getOrgEnabledChannels(organizationId)).has(channel);
}

/**
 * Respuesta para una superficie de un canal apagado. 404 y no 403 a
 * propósito: si el canal no está encendido, ese endpoint no existe en esta
 * instancia — no hay nada que revelar sobre él.
 */
export function channelDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}

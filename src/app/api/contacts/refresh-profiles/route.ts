import { withCapability } from "@/lib/api";
import { countMissingProfiles, refreshMissingProfiles } from "@/server/contacts/profile-refresh";

export const dynamic = "force-dynamic";

/** Cuántos contactos de Messenger/Instagram siguen sin nombre real o sin foto (y se pueden volver a consultar). */
export const GET = withCapability("contacts_edit", async (session) =>
  Response.json({ pending: await countMissingProfiles(session.organizationId) })
);

/**
 * «Actualizar nombres y fotos»: vuelve a preguntarle a Meta por hasta 15 contactos sin nombre real o sin foto. Se llama
 * varias veces hasta que `remaining` llegue a 0. No pisa nombres ni fotos puestos a mano.
 */
export const POST = withCapability("contacts_edit", async (session) =>
  Response.json(await refreshMissingProfiles(session.organizationId))
);

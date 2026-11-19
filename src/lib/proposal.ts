import { z } from "zod";

/**
 * Plantilla de la propuesta formal que el negocio manda por la conversación.
 * Se guarda por organización (agent_profile.proposal_template) para que
 * mandarla sea un clic; el precio y las condiciones se pueden ajustar por
 * cliente antes de enviar.
 */
export const proposalTemplateSchema = z.object({
  title: z.string().trim().min(1).max(80),
  intro: z.string().trim().max(600),
  includes: z.array(z.string().trim().min(1).max(160)).max(20),
  /** Centavos enteros. null = "precio a convenir" (no se inventa un monto). */
  amountCents: z.number().int().min(0).max(100_000_000).nullable(),
  currency: z.string().trim().min(3).max(3),
  cycle: z.enum(["mensual", "anual", "unico"]),
  vat: z.enum(["mas_iva", "incluido", "ninguno"]),
  /** Texto libre: cancelación, límites, forma de pago… lo que el negocio acuerde. */
  conditions: z.string().trim().max(1500),
  includeExport: z.boolean(),
  includePrivacy: z.boolean(),
});

export type ProposalTemplate = z.infer<typeof proposalTemplateSchema>;

export const DEFAULT_PROPOSAL: ProposalTemplate = {
  title: "Propuesta de servicio",
  intro: "Gracias por tu interés. Esta es la propuesta con el alcance y las condiciones del servicio.",
  includes: [],
  amountCents: null,
  currency: "MXN",
  cycle: "mensual",
  vat: "ninguno",
  conditions: "",
  includeExport: true,
  includePrivacy: true,
};

export const VAT_LABEL: Record<ProposalTemplate["vat"], string> = {
  mas_iva: "+ IVA",
  incluido: "IVA incluido",
  ninguno: "",
};

export const CYCLE_LABEL: Record<ProposalTemplate["cycle"], string> = {
  mensual: "al mes",
  anual: "al año",
  unico: "pago único",
};

/** Verificado contra el producto: ver CLAUDE.md (multi-tenant, cifrado, 2FA, bitácora). */
export const PRIVACY_POINTS = [
  "Los datos de cada negocio viven aislados de los de otros negocios.",
  "Las credenciales de tus canales y las claves de IA se guardan cifradas.",
  "Verificación en dos pasos (2FA) disponible para tu equipo.",
  "Bitácora de actividad de las acciones administrativas.",
  "Puedes eliminar contactos y sus conversaciones cuando lo necesites.",
];

export const EXPORT_POINT =
  "Puedes descargar tus contactos y tus conversaciones en CSV (compatible con Excel) cuando quieras.";

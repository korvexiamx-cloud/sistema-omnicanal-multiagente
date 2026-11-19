/**
 * Contrato de los proveedores de pago (tipos y errores). Vive aparte de `providers.ts` para que cada adaptador pueda
 * importarlo sin crear un ciclo con el registro.
 */
export const PAYMENT_PROVIDERS = ["stripe", "mercadopago", "paypal"] as const;
export type PaymentProviderId = (typeof PAYMENT_PROVIDERS)[number];

export const PROVIDER_LABEL: Record<PaymentProviderId, string> = {
  stripe: "Stripe",
  mercadopago: "Mercado Pago",
  paypal: "PayPal",
};

export function isProviderId(v: unknown): v is PaymentProviderId {
  return typeof v === "string" && (PAYMENT_PROVIDERS as readonly string[]).includes(v);
}

/** Error de un proveedor, ya normalizado: `reconnectRequired` = credencial vencida o revocada (nunca un hipo). */
export class ProviderError extends Error {
  reconnectRequired: boolean;
  /** El link/recurso ya no existe en el proveedor (p. ej. se creó con otra clave). */
  notFound: boolean;
  constructor(message: string, opts: { reconnectRequired?: boolean; notFound?: boolean } = {}) {
    super(message);
    this.name = "ProviderError";
    this.reconnectRequired = opts.reconnectRequired ?? false;
    this.notFound = opts.notFound ?? false;
  }
}

export type CreateLinkInput = {
  organizationId: string;
  leadId: string;
  /** Id de nuestra fila `payment_link`: viaja como referencia para conciliar el webhook. */
  paymentLinkId: string;
  amountCents: number;
  currency: string;
  description: string;
};

export type ProviderLink = { externalId: string; url: string };

export type ProviderAdapter = {
  id: PaymentProviderId;
  /** ¿Esta organización ya conectó el proveedor? */
  isConnected(organizationId: string): Promise<boolean>;
  createLink(input: CreateLinkInput): Promise<ProviderLink>;
  /** Idempotente: desactivar algo ya desactivado o inexistente no es error. */
  deactivate(organizationId: string, externalId: string): Promise<void>;
  isPaid(organizationId: string, externalId: string): Promise<boolean>;
};

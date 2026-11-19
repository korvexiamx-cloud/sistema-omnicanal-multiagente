/**
 * ¿Puede este agente mandar links de pago por chat? Regla PURA y probada: hace falta que el negocio tenga un proveedor
 * de pagos conectado (y la bandera de la instancia) Y que el agente no tenga apagado su interruptor
 * (`agent_profile.payment_links_enabled`, de fábrica APAGADO: solo `true` enciende; `null`/`undefined` cuentan como apagado).
 */
export function agentMaySendPaymentLinks(providerConnected: boolean, agentFlag: boolean | null | undefined): boolean {
  return providerConnected && agentFlag === true;
}

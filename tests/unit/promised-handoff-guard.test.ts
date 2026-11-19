import { describe, expect, it } from "vitest";
import { promisesHumanHandoff } from "@/server/ai/pipeline";

/**
 * El modelo dice "te conecto con un asesor" / "voy a conectarte con Luisa"
 * como action:"reply" en vez de ejecutar assign_agent/handoff -- visto en
 * vivo, repetido, en varias conversaciones reales de Telegram: la
 * conversación se quedaba "Sin asignar" con la IA todavía "Respondiendo"
 * mientras el cliente creía que ya lo estaban atendiendo. Esta guardia
 * detecta la promesa para forzar el handoff real.
 */
describe("promisesHumanHandoff", () => {
  it.each([
    "Te voy a conectar con un asesor que puede ayudarte con paquetes que viajan en autobús.",
    "Voy a conectarte con Luisa, quien te ayudará a planear una luna de miel de lujo.",
    "Con gusto te conectaré con Luisa, quien te ayudará a encontrar opciones de lujo.",
    "Un asesor se encargará de compartirte los datos para la transferencia electrónica.",
    "Un asesor te ayudará con tu situación.",
    "Un asesor humano te contactará en breve.",
    "Te paso con un asesor para que te ayude mejor.",
  ])("detecta la promesa de conexión humana: %s", (text) => {
    expect(promisesHumanHandoff(text)).toBe(true);
  });

  it.each([
    "No tengo esa política a la mano, déjame confirmar con el equipo.",
    "El trayecto de Ciudad A a Ciudad B generalmente dura alrededor de 4 a 5 horas.",
    "Perfecto, Carlos y Laura. Estoy formalizando su reserva.",
    "Puedo ayudarte a encontrar vuelos, hoteles, paquetes y opciones de viaje.",
    "Sí, tenemos varios viajes internacionales. Aquí te muestro dos opciones.",
  ])("NO marca texto normal sin promesa de conexión: %s", (text) => {
    expect(promisesHumanHandoff(text)).toBe(false);
  });
});

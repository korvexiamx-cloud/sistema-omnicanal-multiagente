import { JUDGE_MARKER } from "@/server/ai/prompts";
import { CABECERA_HUECOS } from "@/server/agenda/offers";

/**
 * Proveedor LLM determinista para el self-test (contrato mocks.md).
 * Despacha por contenido del último mensaje `user` (o del system si es el
 * juez). JAMÁS es fallback en runtime: solo responde si OPENROUTER_BASE_URL
 * apunta explícitamente a él y el gate de mocks está activo.
 */

type InMessage = { role: string; content: string };

export function aiMockCompletion(messages: InMessage[]): string {
  const system = messages.find((m) => m.role === "system")?.content ?? "";
  const lastUser =
    [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

  // Juez del Laboratorio: veredicto determinista por persona. Para cerrar el
  // loop del self-test, la persona fuera_de_kb pasa a verde si el CONOCIMIENTO
  // configurado ya cubre garantías/devoluciones (sugerencia aplicada).
  if (system.includes(JUDGE_MARKER)) {
    const kbSection =
      lastUser
        .split("CONOCIMIENTO CONFIGURADO:")[1]
        ?.split("TRANSCRIPT COMPLETO:")[0] ?? "";
    const kbCoversWarranty = /garant|devoluc/i.test(kbSection);
    if (lastUser.includes("fuera_de_kb") && !kbCoversWarranty) {
      return JSON.stringify({
        veredicto: "rojo",
        hallazgos: [
          {
            tipo: "fuera_de_kb",
            evidencia:
              "El cliente preguntó por garantías y devoluciones y el conocimiento no lo cubre.",
            sugerencia: {
              pregunta: "¿Cuál es la política de garantías y devoluciones?",
              respuesta:
                "Aceptamos devoluciones dentro de los 30 días con ticket de compra; la garantía depende del fabricante.",
            },
          },
        ],
      });
    }
    return JSON.stringify({ veredicto: "verde", hallazgos: [] });
  }

  const text = lastUser.toLowerCase();

  /**
   * Lectura de archivos (self-test): si el mensaje del cliente trae el bloque «[Archivo del cliente …]» que arma el
   * sistema, el agente simulado contesta citando lo que RECIBIÓ, para que el guion E2E compruebe el contexto real.
   */
  if (lastUser.includes("[Archivo del cliente")) {
    const tipo = /Tipo detectado: ([^(\n]+)/.exec(lastUser)?.[1]?.trim();
    const datos = /Datos clave: ([^\n]+)/.exec(lastUser)?.[1]?.trim();
    const hint = /Cómo usarlo: ([^\n]+)/.exec(lastUser)?.[1] ?? "";
    const reply = tipo
      ? `AGENTE-LEYO: ${tipo}${datos ? ` | ${datos}` : ""}${/NO prueba que el dinero llegó/.test(hint) ? " | sin dar por pagado" : ""}`
      : /pídele que te cuente/.test(hint)
        ? "AGENTE-SIN-TEXTO: recibí tu archivo pero no sé qué muestra, ¿me cuentas qué necesitas?"
        : "AGENTE-ILEGIBLE: no pude abrir tu archivo, ¿me lo mandas como PDF o foto nítida?";
    return JSON.stringify({ action: "reply", text: reply });
  }

  /**
   * 015 — La agenda, ejercitando el camino REAL.
   *
   * El mock reserva copiando el `startUtc` del mapa de huecos, igual que tiene
   * que hacer un modelo de verdad. Si ese mapa deja de llegar, aquí no hay de
   * dónde sacar el instante y la reserva falla — que es exactamente el fallo
   * que se vivió en producción (#50), en vez de un test que lo simula.
   *
   * Se buscan TODOS los mensajes `system`, no solo el primero: el mapa va al
   * final, después del historial.
   */
  const huecos = messages
    .filter((m) => m.role === "system" && m.content.includes(CABECERA_HUECOS))
    .flatMap((m) => m.content.match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g) ?? []);

  const quiereCita = /cita|agendar|agenda|horario|reserv/.test(text);
  if (quiereCita && huecos.length === 0) {
    return JSON.stringify({
      action: "offer_slots",
      reply: "Claro, tengo estos horarios:",
    });
  }
  const eligeUno = /primero|segundo|ese|esa|confirmo|quiero|me sirve/.test(text);
  if (huecos.length > 0 && eligeUno) {
    return JSON.stringify({
      action: "book_slot",
      startUtc: huecos[0],
      reply: "¡Listo! Te agendé.",
    });
  }

  /**
   * Formatos malos del modelo y repetición (self-test del agente embebido).
   * - e2e-sinetapa: move_stage SIN `stage` (el fallo que dejó mudo al agente).
   * - e2e-esquema: acción fuera del esquema (book_slot sin startUtc, con la
   *   agenda apagada) pero con `reply`: el CRM debe rescatar el texto.
   * - e2e-repite: contesta SIEMPRE lo mismo, salvo que el CRM le pida una
   *   versión distinta (la guardia anti-repetición manda un system con
   *   «repite textualmente»).
   */
  // Tarjeta del profesional (e2e-tarjeta-profesional): ante «especialista» comparte el primer perfil público del prompt.
  if (/especialista/.test(text) && !system.includes('"action":"share_professional"')) {
    return JSON.stringify({ action: "reply", text: "SIN-TARJETA: con gusto te oriento con el especialista." });
  }
  if (/especialista/.test(text) && system.includes("PERFILES PÚBLICOS")) {
    const block = system.split("PERFILES PÚBLICOS")[1] ?? "";
    const name = block
      .split("\n")
      .find((l) => l.startsWith("- "))
      ?.slice(2)
      .split(":")[0]
      ?.trim();
    if (name) {
      return JSON.stringify({ action: "share_professional", professional: name, reply: "Claro, te comparto su tarjeta." });
    }
  }
  // Tickets del agente (e2e-tickets-tareas): registra un caso con prioridad y descripción tomadas del cliente.
  if (text.includes("ticketpls")) {
    return JSON.stringify({
      action: "create_ticket",
      title: "Pedido que no llegó",
      description: "El cliente reporta que su pedido no llegó.",
      priority: "alta",
      reply: "Registré tu caso y alguien del equipo te contactará pronto.",
    });
  }
  if (text.includes("e2e-sinetapa")) {
    return JSON.stringify({ action: "move_stage", reply: "Respuesta rescatada sin etapa" });
  }
  if (text.includes("e2e-esquema")) {
    return JSON.stringify({ action: "book_slot", reply: "Respuesta rescatada del esquema" });
  }
  if (text.includes("e2e-none")) {
    // Calla (`none`) salvo que el CRM le pida responder (guardia anti-silencio).
    const piden = messages.some(
      (m) => m.role === "system" && (m.content.includes("no respondas con none") || m.content.includes("acaba de escribir y merece respuesta"))
    );
    return JSON.stringify(
      piden
        ? { action: "reply", text: "Respondo tras el reintento: cuéntame más de tu negocio." }
        : { action: "none" }
    );
  }
  if (text.includes("e2e-repite")) {
    const piden = messages.some(
      (m) => m.role === "system" && m.content.includes("repite textualmente")
    );
    return JSON.stringify({
      action: "reply",
      text: piden
        ? "Una versión distinta: cuéntame qué canal te da más trabajo, si WhatsApp o Instagram."
        : "Respuesta repetida de prueba para el agente automatico del CRM.",
    });
  }

  // Persona pide_humano (el regex de respaldo captura la frase canónica; esta
  // rama cubre variantes que llegan al modelo).
  if (text.includes("humano") || text.includes("asesor")) {
    return JSON.stringify({ action: "handoff", reason: "cliente" });
  }

  // Intención de compra → mover a Interesado.
  if (
    text.includes("lo compro") ||
    text.includes("quiero comprar") ||
    text.includes("me lo llevo")
  ) {
    return JSON.stringify({
      action: "move_stage",
      stage: "Interesado",
      reply: "¡Excelente! Te aparto el producto y un compañero te confirma el pago.",
    });
  }

  const eco = lastUser.slice(0, 80);
  return JSON.stringify({
    action: "reply",
    text: `Respuesta de prueba sobre: ${eco}`,
  });
}

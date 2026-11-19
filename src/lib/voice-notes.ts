/**
 * Texto que se le manda al cliente cuando escribe con una nota de voz y el
 * agente no la puede escuchar (audio apagado, sin key o transcripción fallida).
 * Cada negocio puede cambiarlo en Ajustes → IA; este es el de por defecto.
 */
export const DEFAULT_VOICE_FALLBACK_TEXT =
  "Hola, por el momento no puedo escuchar notas de voz. ¿Me lo puedes escribir por aquí? Así te ayudo más rápido.";

/**
 * Con el audio ENCENDIDO pero sin poder sacar texto de esta nota (salió casi vacía, muy corta, con ruido, o el
 * proveedor falló un momento): NO se le dice «no puedo escuchar notas de voz» —no es cierto— sino que se le pide
 * repetirla. El texto «no puedo escuchar» es solo para cuando el audio está apagado.
 */
export const DEFAULT_VOICE_RETRY_TEXT =
  "No alcancé a escuchar bien tu audio 🎧. ¿Me lo repites, o me lo escribes por aquí?";

export const MAX_VOICE_FALLBACK_LENGTH = 500;

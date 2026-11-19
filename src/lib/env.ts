import { z } from "zod";

/**
 * Validación central del entorno.
 *
 * Lazy + memoizada: se evalúa en el primer uso en runtime, nunca al importar.
 * Durante `next build` no hay secretos (la imagen se construye sin ellos), así
 * que en esa fase se aceptan placeholders — los valores reales llegan al boot.
 */

const envSchema = z.object({
  APP_BASE_URL: z.string().url(),
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z
    .string()
    .min(16)
    // El valor de ejemplo de `.env.example` es público: firmaría sesiones con una llave que todos conocen.
    .refine((v) => !/^REEMPLAZA/i.test(v.trim()), {
      message: "BETTER_AUTH_SECRET sigue siendo el valor de ejemplo: genera uno con `openssl rand -base64 32`",
    }),
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, {
      message:
        "ENCRYPTION_KEY debe ser 32 bytes en base64 (genera con: openssl rand -base64 32)",
    }),
  META_WEBHOOK_VERIFY_TOKEN: z.string().min(8),
  META_APP_SECRET: z.string().optional(),
  META_GRAPH_API_VERSION: z.string().default("v25.0"),
  META_GRAPH_BASE_URL: z.string().url().default("https://graph.facebook.com"),
  // Proveedor LLM del agente — nuevas variables genéricas (preferidas).
  // Sin AI_PROVIDER, se infiere: si hay OPENROUTER_API_TOKEN pero no
  // AI_API_KEY, la instancia sigue en modo OpenRouter (compat hacia atrás).
  AI_PROVIDER: z.enum(["openai", "anthropic", "openrouter"]).optional(),
  AI_API_KEY: z.string().optional(),
  AI_BASE_URL: z.string().url().optional(),
  AI_MODEL: z.string().optional(),
  AI_JUDGE_MODEL: z.string().optional(),
  // Variables OpenRouter — se conservan como alias legado de las de arriba.
  OPENROUTER_API_TOKEN: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().optional(),
  OPENROUTER_MODEL: z.string().optional(),
  OPENROUTER_JUDGE_MODEL: z.string().optional(),
  // Voz: transcribir notas de audio entrantes y/o responder con audio.
  // Independiente del proveedor de chat (Anthropic no ofrece STT/TTS propio):
  // requiere una API key de OpenAI dedicada. Sin ella, el audio entrante se
  // guarda igual pero sin transcripción, y nunca se generan respuestas de voz.
  AUDIO_API_KEY: z.string().optional(),
  AUDIO_STT_MODEL: z.string().default("whisper-1"),
  AUDIO_TTS_MODEL: z.string().default("tts-1"),
  AUDIO_TTS_VOICE: z.string().default("alloy"),
  // "on" para que el agente responda con nota de voz cuando el cliente le
  // escribió con una. Apagado por defecto.
  AI_VOICE_REPLIES: z.string().optional(),
  // 014/017: canales encendidos, separados por coma. WhatsApp siempre esta on.
  // Ej.: CHANNELS=whatsapp,instagram,messenger. Sin ella, la instancia es solo
  // WhatsApp y las superficies de los demas canales responden 404.
  CHANNELS: z.string().optional(),
  // 015: motor de agenda. Apagado por defecto — sin el, toda la superficie de
  // agenda responde 404 y la UI no la menciona. Ej.: AGENDA=on
  AGENDA: z.string().optional(),
  // Laboratorio (pestaña PRUEBAS). Apagado por defecto: sin el, no hay pestaña ni
  // pagina y /api/lab/* responde 404. Cada corrida gasta tokens de IA. Ej.: LAB=on
  LAB: z.string().optional(),
  // 018: catálogo de productos/servicios que el agente puede recomendar.
  // Apagado por defecto: sin ella no hay pantalla en Ajustes, ni rutas, ni
  // menciones de productos en el prompt del agente. Ej.: CATALOGO=on
  CATALOGO: z.string().optional(),
  // Pagos (Stripe): links de cobro que el agente manda al cliente. Apagado
  // por defecto: sin ella no hay pantalla en Ajustes, ni webhook, ni menciones
  // de cobro en el prompt del agente. Ej.: PAGOS=on
  PAGOS: z.string().optional(),
  // 015: bases de los conectores. Solo se sobreescriben para apuntar a los
  // mocks en el self-test; en producción se usan las reales.
  GOOGLE_CAL_BASE_URL: z
    .string()
    .url()
    .default("https://www.googleapis.com/calendar/v3"),
  GOOGLE_OAUTH_BASE_URL: z.string().url().default("https://oauth2.googleapis.com"),
  // Sincronización de Google Calendar por persona/ubicación: UNA app OAuth de la
  // instancia (la del operador); cada persona solo autoriza su cuenta. Sin ellas
  // la función no aparece. La app debe estar PUBLICADA en producción en Google
  // Cloud (en modo prueba el permiso caduca a los 7 días).
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),
  GOOGLE_AUTH_URL: z.string().url().default("https://accounts.google.com/o/oauth2/v2/auth"),
  // 017/014 — el operador como Tech Provider: UNA app de Meta para toda la
  // instancia (todas las organizaciones-cliente la comparten), en vez de que
  // cada negocio cree la suya. Sin estas variables, Messenger/Instagram solo
  // se conectan pegando un token a mano (BYO app); con ellas, aparece el
  // botón "Continuar con Facebook/Instagram" y el negocio nunca toca
  // developers.facebook.com.
  FACEBOOK_APP_ID: z.string().optional(),
  FACEBOOK_APP_SECRET: z.string().optional(),
  // Configuration ID de un login "Facebook Login for Business" (recomendado
  // por Meta para tech providers: acota de una vez los permisos que se piden
  // — pages_show_list, pages_messaging — sin listarlos en la URL).
  FACEBOOK_LOGIN_CONFIG_ID: z.string().optional(),
  // Instagram API with Instagram Login (2024): app y flujo de OAuth propios,
  // separados de Facebook Login — no requiere que el negocio tenga página.
  INSTAGRAM_APP_ID: z.string().optional(),
  INSTAGRAM_APP_SECRET: z.string().optional(),
  // WhatsApp Embedded Signup (Tech Provider): la misma app de Meta para toda la
  // instancia. Sin estas variables el botón "Conectar con Meta" no aparece y
  // WhatsApp se conecta pegando el token a mano. WHATSAPP_APP_SECRET cae a
  // META_APP_SECRET / FACEBOOK_APP_SECRET si no se define.
  WHATSAPP_APP_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_CONFIG_ID: z.string().optional(),
  ALLOW_SIGNUP: z.string().optional(),
  // Multi-tenant: correos (separados por coma) con permiso para crear y
  // administrar organizaciones-cliente desde /admin/clientes. Sin esta
  // variable esa superficie no existe para nadie, ni siquiera el owner de la
  // primera organización.
  SUPERADMIN_EMAILS: z.string().optional(),
  AGENT_COALESCE_MS: z.coerce.number().int().min(0).default(6000),
  // Topes de uso del agente (cada turno puede costar varias llamadas al modelo). 0 = sin tope. Por conversación en 10 minutos
  // (un cliente real no escribe tanto; un script sí) y por negocio al día.
  AGENT_MAX_TURNS_PER_CONVERSATION_10MIN: z.coerce.number().int().min(0).default(40),
  AGENT_MAX_TURNS_PER_ORG_DAY: z.coerce.number().int().min(0).default(5000),
  WA_MOCK_ENABLED: z.string().optional(),
  // API key de un cerebro externo que conduzca la conversación por /api/bot/*.
  // Sin ella, toda esa superficie responde 401.
  BOT_API_KEY: z.string().optional(),
  /** Organización a la que le habla el cerebro externo (obligatoria si la instancia tiene varias). */
  BOT_ORG_ID: z.string().optional(),
  // 008: volumen local de adjuntos (constitución II: sin S3/R2).
  MEDIA_DIR: z.string().default("./.dev-media"),
  NODE_ENV: z.string().default("development"),
});

type Env = z.infer<typeof envSchema>;

const BUILD_PLACEHOLDERS: Record<string, string> = {
  APP_BASE_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://build:build@localhost:5432/build",
  BETTER_AUTH_SECRET: "placeholder-build-secret",
  ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
  META_WEBHOOK_VERIFY_TOKEN: "placeholder-verify-token",
};

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const isBuild = process.env.NEXT_PHASE === "phase-production-build";
  // Los strings vacíos cuentan como ausentes: los compose/paneles suelen
  // inyectar VAR="" para opcionales y eso debe activar los defaults.
  const source = isBuild
    ? { ...BUILD_PLACEHOLDERS, ...stripEmpty(process.env) }
    : stripEmpty(process.env);
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("\n  ");
    throw new Error(
      `Variables de entorno inválidas o faltantes:\n  ${missing}\n` +
        "Revisa .env.example para la guía de cada variable."
    );
  }
  cached = parsed.data;
  return cached;
}

function stripEmpty(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && v !== "") out[k] = v;
  }
  return out;
}

/** true si el entorno de pruebas interno (mocks) está habilitado y NO es producción. */
export function isMockEnabled(): boolean {
  return (
    process.env.WA_MOCK_ENABLED === "true" &&
    process.env.NODE_ENV !== "production"
  );
}

/** true si hay una key de audio (STT/TTS) configurada — feature independiente. */
export function isAudioConfigured(): boolean {
  const token = process.env.AUDIO_API_KEY;
  return typeof token === "string" && token.trim().length > 0;
}

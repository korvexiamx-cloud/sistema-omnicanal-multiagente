import type { z } from "zod";
import { getEnv } from "@/lib/env";
import { decideAiKey } from "@/lib/ai-source";
import { getAiCredentialsByOrg } from "@/server/ai/credentials";
import { getOrgSources } from "@/server/ai/source";
import { recordAiUsage } from "@/server/ai/usage";

/**
 * Adaptador LLM multi-proveedor (OpenAI, Anthropic/Claude u OpenRouter) —
 * ÚNICA frontera con el proveedor de IA (Constitución II). Regla operativa:
 * la salida del modelo es impredecible; todo consumo pasa por extracción
 * robusta + Zod + reintentos, y un hipo del proveedor jamás propaga
 * excepción (resultado `error` tipado).
 *
 * Multi-tenant: cada organización trae y cobra su propia API key
 * (`ai_credentials`, cifrada — ver `server/ai/credentials.ts`). Las
 * variables `AI_*`/`OPENROUTER_*` de la instancia son solo el fallback para
 * quien aún no configuró la suya en Ajustes → IA.
 */

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ChatJsonResult<T> =
  | { ok: true; data: T; raw: string }
  | { ok: false; error: "not_configured" | "provider_error" | "invalid_output"; detail: string };

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 500;

export async function chatJson<T>(
  schema: z.ZodType<T>,
  messages: ChatMessage[],
  opts?: {
    organizationId?: string;
    model?: string;
    judge?: boolean;
    timeoutMs?: number;
    /** Rescata un valor válido de un JSON que no cumple el esquema (o null). */
    salvage?: (extracted: unknown) => T | null;
  }
): Promise<ChatJsonResult<T>> {
  const config = await resolveAiConfig(opts?.organizationId);
  if (!config) {
    return {
      ok: false,
      error: "not_configured",
      detail: "Sin proveedor de IA configurado (ni por organización ni por instancia)",
    };
  }
  const model =
    opts?.model ?? (opts?.judge ? config.judgeModel ?? config.model : config.model);
  if (!model?.trim()) {
    return {
      ok: false,
      error: "not_configured",
      detail: "Sin modelo configurado para este proveedor",
    };
  }

  let lastDetail = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const attemptMessages: ChatMessage[] =
      attempt === 1
        ? messages
        : [
            ...messages,
            {
              role: "system",
              content:
                "STRICT: tu respuesta anterior no fue JSON válido según el esquema. Responde ÚNICAMENTE el objeto JSON, sin explicaciones ni markdown.",
            },
          ];
    try {
      const { text: raw, usage } = await callProvider(config, model, attemptMessages, opts?.timeoutMs);
      // Cada intento facturado cuenta, aunque su salida no sirva.
      if (opts?.organizationId && usage) {
        void recordAiUsage({
          organizationId: opts.organizationId,
          kind: "chat",
          provider: config.provider,
          model,
          inputTokens: usage.input,
          outputTokens: usage.output,
        });
      }
      const extracted = extractJson(raw);
      if (extracted === null) {
        lastDetail = `sin JSON extraíble (raw=${truncate(raw)})`;
        continue;
      }
      const parsed = schema.safeParse(extracted);
      if (!parsed.success) {
        lastDetail = `no cumple el esquema: ${parsed.error.issues
          .map((i) => i.path.join(".") + " " + i.message)
          .join("; ")} (raw=${truncate(raw)})`;
        // Un campo mal formado no debe tirar una respuesta que sí trae texto:
        // si el consumidor sabe rescatarla, se usa en vez de reintentar.
        const salvaged = opts?.salvage?.(extracted) ?? null;
        if (salvaged !== null) {
          console.error(`[agente] esquema incumplido, se rescató la respuesta: ${lastDetail}`);
          return { ok: true, data: salvaged, raw };
        }
        continue;
      }
      return { ok: true, data: parsed.data, raw };
    } catch (err) {
      lastDetail = err instanceof Error ? err.message : String(err);
      if (attempt < MAX_ATTEMPTS) {
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }

  return {
    ok: false,
    error: lastDetail.includes("esquema") || lastDetail.includes("JSON")
      ? "invalid_output"
      : "provider_error",
    detail: lastDetail,
  };
}

export type AiProvider = "openai" | "anthropic" | "openrouter";

export type AiConfig = {
  provider: AiProvider;
  apiKey: string;
  baseUrl: string;
  model: string | undefined;
  judgeModel: string | undefined;
};

export function defaultBaseUrl(provider: AiProvider): string {
  switch (provider) {
    case "anthropic":
      return "https://api.anthropic.com";
    case "openrouter":
      return "https://openrouter.ai/api";
    case "openai":
      return "https://api.openai.com";
  }
}

/**
 * Resuelve la configuración efectiva del proveedor: primero la key propia de
 * la organización (Ajustes → IA); si no tiene una conectada, cae a las
 * variables de la instancia — con la misma compatibilidad hacia atrás de
 * siempre (`OPENROUTER_*` sigue funcionando sin tocar nada).
 */
export async function resolveAiConfig(organizationId?: string): Promise<AiConfig | null> {
  const env = getEnv();
  const instanceKey = (env.AI_API_KEY ?? env.OPENROUTER_API_TOKEN)?.trim();
  if (organizationId) {
    const [org, sources] = await Promise.all([getAiCredentialsByOrg(organizationId), getOrgSources(organizationId)]);
    // Quién paga (lib/ai-source.ts): un negocio de autoservicio sin elegir NO cae en silencio a la llave del operador,
    // uno con su propia llave nunca usa la del operador y la del operador se cobra aparte.
    const decision = decideAiKey({
      source: sources.aiSource,
      orgKey: org ? { providedBy: org.providedBy } : null,
      hasInstanceKey: Boolean(instanceKey),
    });
    if (decision.use === "none") return null;
    if (decision.use === "org" && org) {
      return {
        provider: org.provider,
        apiKey: org.apiKey,
        baseUrl: org.baseUrl ?? defaultBaseUrl(org.provider),
        model: org.model,
        judgeModel: org.judgeModel ?? undefined,
      };
    }
  }

  const apiKey = env.AI_API_KEY ?? env.OPENROUTER_API_TOKEN;
  if (!apiKey?.trim()) return null;
  const usingLegacy = !env.AI_API_KEY && !!env.OPENROUTER_API_TOKEN;
  const provider: AiProvider =
    env.AI_PROVIDER ?? (usingLegacy ? "openrouter" : "openai");
  const baseUrl = env.AI_BASE_URL ?? env.OPENROUTER_BASE_URL ?? defaultBaseUrl(provider);
  const model = env.AI_MODEL ?? env.OPENROUTER_MODEL;
  const judgeModel = env.AI_JUDGE_MODEL ?? env.OPENROUTER_JUDGE_MODEL;
  return { provider, apiKey, baseUrl, model, judgeModel };
}

export class AiConnectionError extends Error {}

/**
 * Verifica que una API key funciona ANTES de guardarla (contrato del botón
 * "Probar conexión", igual que Stripe). Un solo request barato: listar
 * modelos — ningún proveedor cobra por eso.
 */
export async function testAiConnection(config: {
  provider: AiProvider;
  apiKey: string;
  baseUrl?: string | null;
}): Promise<void> {
  const baseUrl = config.baseUrl ?? defaultBaseUrl(config.provider);
  const url = `${baseUrl}/v1/models`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers:
        config.provider === "anthropic"
          ? { "x-api-key": config.apiKey, "anthropic-version": "2023-06-01" }
          : { Authorization: `Bearer ${config.apiKey}` },
    });
  } catch {
    throw new AiConnectionError("No se pudo contactar al proveedor de IA");
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new AiConnectionError(
      `El proveedor respondió ${res.status}: ${truncate(text)}`
    );
  }
}

/** true si hay proveedor de IA disponible para esta organización (propio o de instancia). */
export async function isAiConfiguredForOrg(organizationId: string): Promise<boolean> {
  return (await resolveAiConfig(organizationId)) !== null;
}

async function callProvider(
  config: AiConfig,
  model: string,
  messages: ChatMessage[],
  timeoutMs = 60_000
): Promise<ProviderReply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return config.provider === "anthropic"
      ? await callAnthropic(config, model, messages, controller.signal)
      : await callOpenAiCompatible(config, model, messages, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

type ProviderReply = { text: string; usage: { input: number; output: number } | null };

/** OpenAI y OpenRouter comparten el mismo formato de Chat Completions. */
async function callOpenAiCompatible(
  config: AiConfig,
  model: string,
  messages: ChatMessage[],
  signal: AbortSignal
): Promise<ProviderReply> {
  const res = await fetch(`${config.baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      // El token jamás se loguea; solo viaja en este header.
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, messages }),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`proveedor respondió ${res.status}: ${truncate(text)}`);
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = json.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.length === 0) {
    throw new Error("respuesta del proveedor sin contenido");
  }
  const u = json.usage;
  return {
    text: content,
    usage: u ? { input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0 } : null,
  };
}

/**
 * Adaptador nativo de Anthropic (Messages API): system separado del
 * historial, y solo alterna user/assistant. Los mensajes `system` que se
 * inyectan a mitad de conversación (reintento STRICT, mapa de huecos) se
 * pliegan dentro del bloque `system`, porque Anthropic no acepta ese rol
 * intercalado.
 */
async function callAnthropic(
  config: AiConfig,
  model: string,
  messages: ChatMessage[],
  signal: AbortSignal
): Promise<ProviderReply> {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const turns = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role, content: m.content }));

  const res = await fetch(`${config.baseUrl}/v1/messages`, {
    method: "POST",
    headers: {
      "x-api-key": config.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: system || undefined,
      messages: turns,
    }),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`proveedor respondió ${res.status}: ${truncate(text)}`);
  }
  const json = (await res.json()) as {
    content?: { type?: string; text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const content = json.content
    ?.filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("");
  if (!content) {
    throw new Error("respuesta del proveedor sin contenido");
  }
  const u = json.usage;
  return {
    text: content,
    usage: u ? { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0 } : null,
  };
}

/**
 * Extracción robusta de JSON de una respuesta de modelo:
 * 1) bloque ```json ... ``` (o ``` ... ```), 2) el texto completo,
 * 3) del primer `{` al último `}`.
 */
export function extractJson(raw: string): unknown | null {
  const candidates: string[] = [];
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.push(fence[1].trim());
  candidates.push(raw.trim());
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first !== -1 && last > first) {
    candidates.push(raw.slice(first, last + 1));
  }
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      // siguiente candidato
    }
  }
  return null;
}

function truncate(s: string, n = 300): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

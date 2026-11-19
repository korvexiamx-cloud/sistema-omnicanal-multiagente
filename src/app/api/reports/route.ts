import { withPage } from "@/lib/api";
import { getReportMetrics } from "@/server/reports/metrics";

export const dynamic = "force-dynamic";

const PRESETS = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
} as const;
type Preset = keyof typeof PRESETS;

function isPreset(v: string | null): v is Preset {
  return v === "7d" || v === "30d" || v === "90d";
}

/** Reportes de conversión: por etapa, canal y agente (IA vs humano). */
export const GET = withPage("reports", async (session, req: Request) => {
  const url = new URL(req.url);
  const rangeParam = url.searchParams.get("range");
  const preset: Preset = isPreset(rangeParam) ? rangeParam : "30d";

  const until = new Date();
  const since = new Date(until);
  since.setDate(since.getDate() - PRESETS[preset]);

  const metrics = await getReportMetrics(session.organizationId, { since, until });
  return Response.json({ preset, ...metrics });
});

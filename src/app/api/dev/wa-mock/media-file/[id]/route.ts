import { mockGuard } from "@/lib/dev-guard";
import { fixtureBytes, fixtureInfo } from "@/server/dev/wa-mock-fixtures";

/**
 * Binario de prueba del wa-mock (media proxy del bot). La metadata del mock de
 * Graph apunta aquí como la "url" efímera del adjunto.
 */
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const guard = mockGuard();
  if (guard) return guard;
  const { id } = await ctx.params;
  const fixture = fixtureBytes(id);
  if (fixture) {
    return new Response(new Uint8Array(fixture), { headers: { "content-type": fixtureInfo(id)?.mime ?? "application/octet-stream" } });
  }
  const isPdf = id.includes("pdf");
  return new Response(Buffer.from("wa-mock-media"), {
    headers: {
      "content-type": isPdf ? "application/pdf" : "image/jpeg",
    },
  });
}

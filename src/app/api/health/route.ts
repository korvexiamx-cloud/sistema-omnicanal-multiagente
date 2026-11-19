import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { APP_VERSION, resolveBuildCommit } from "@/lib/version";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // La zona horaria que ve la sesión: debe ser UTC (ver `connection.TimeZone` en lib/db). Se expone para poder
    // confirmarlo con un `curl`, igual que la versión.
    const rows = (await getDb().execute(sql`select current_setting('TimeZone') as tz`)) as unknown as { tz: string }[];
    const dbTimezone = rows[0]?.tz ?? null;
    // La versión viaja aquí a propósito: confirmar un despliegue tiene que
    // poder hacerse con un `curl`, desde un script o desde la plataforma de
    // hosting, sin abrir la app ni iniciar sesión. Es la única forma de que un
    // pipeline pueda comprobar que el build que subió es el que corre.
    const commit = resolveBuildCommit();
    return Response.json({
      ok: true,
      version: APP_VERSION,
      dbTimezone,
      dbTimezoneOk: dbTimezone === "UTC" || dbTimezone === "Etc/UTC",
      ...(commit ? { commit } : {}),
    });
  } catch {
    return Response.json(
      { ok: false, error: { code: "db_unavailable", message: "Base de datos no disponible" } },
      { status: 503 }
    );
  }
}

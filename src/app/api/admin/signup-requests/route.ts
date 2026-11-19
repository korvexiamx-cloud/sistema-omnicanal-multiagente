import { withSuperAdmin } from "@/lib/api";
import { listSignupRequests } from "@/server/signup/service";

export const dynamic = "force-dynamic";

/** Bandeja de solicitudes de cuenta (las que ya verificaron su correo; todas si no hay correo del sistema). */
export const GET = withSuperAdmin(async () => {
  return Response.json({ requests: await listSignupRequests() });
});

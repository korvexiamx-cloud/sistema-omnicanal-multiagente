import { OrganizationLockedError, requireSession, UnauthorizedError } from "@/lib/auth/session";
import { subscribe } from "@/server/events/bus";
import { canSee, getViewer } from "@/server/inbox/access";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

/**
 * Canal SSE de la bandeja (contrato sse.md).
 * Headers exactos + heartbeat ~25s para sobrevivir detrás de Caddy/Traefik.
 * El servidor no garantiza replay: el cliente hace catch-up con `since=`.
 */
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;
const encoder = new TextEncoder();

export async function GET(req: Request) {
  let session;
  // Cuenta bloqueada (sin plan o pago vencido): el canal en vivo solo trae las respuestas de «Soporte».
  let onlySupport = false;
  try {
    session = await requireSession();
  } catch (err) {
    if (err instanceof OrganizationLockedError) {
      try {
        session = await requireSession({ allowLocked: true });
        onlySupport = true;
      } catch {
        return new Response("No autenticado", { status: 401 });
      }
    } else if (err instanceof UnauthorizedError) {
      return new Response("No autenticado", { status: 401 });
    } else {
      throw err;
    }
  }
  const { organizationId } = session;
  const viewer = await getViewer(session);

  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup?.();
        }
      };

      send(`: conectado\n\n`);

      const unsubscribe = subscribe(organizationId, (event) => {
        if (onlySupport && event.type !== "support.message") return;
        const emit = () =>
          send(
            `event: ${event.type}\n` +
              `id: ${Date.now()}\n` +
              `data: ${JSON.stringify(event.data)}\n\n`
          );
        if (!viewer.restricted) return emit();
        // Un agente solo recibe los eventos de conversaciones que puede ver:
        // sin esto, el canal en vivo filtraría mensajes ajenos.
        const data = event.data as {
          conversation?: {
            assignedUserId: string | null;
            assignedTeamId: string | null;
          };
          conversationId?: string;
        };
        if (data.conversation) {
          if (canSee(viewer, data.conversation)) emit();
          return;
        }
        if (!data.conversationId) return emit();
        void getDb()
          .select({
            assignedUserId: schema.conversation.assignedUserId,
            assignedTeamId: schema.conversation.assignedTeamId,
          })
          .from(schema.conversation)
          .where(eq(schema.conversation.id, data.conversationId))
          .limit(1)
          .then((rows) => {
            if (rows[0] && canSee(viewer, rows[0])) emit();
          })
          .catch(() => null);
      });

      const heartbeat = setInterval(() => send(`: ping\n\n`), HEARTBEAT_MS);

      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // ya cerrado
        }
      };

      req.signal.addEventListener("abort", () => cleanup?.());
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}

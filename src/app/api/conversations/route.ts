import { withAuth } from "@/lib/api";
import { CHANNEL_ORDER, type Channel } from "@/lib/channels";
import { getViewer } from "@/server/inbox/access";
import { listConversations, listConversationsPage, type InboxFilter } from "@/server/inbox/queries";

export const dynamic = "force-dynamic";

const FILTERS: readonly InboxFilter[] = ["all", "unread", "mine", "unassigned", "overdue", "window", "ad", "blocked"];
const MAX_LIMIT = 300;

export const GET = withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  const viewer = await getViewer(session);

  // Modo paginado (la Bandeja): filtros, búsqueda y contadores en el servidor.
  const limitParam = url.searchParams.get("limit");
  if (limitParam) {
    const limit = Math.min(Math.max(Number.parseInt(limitParam, 10) || 100, 1), MAX_LIMIT);
    const offset = Math.max(Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0, 0);
    const filterParam = url.searchParams.get("filter") as InboxFilter | null;
    const inboxParam = url.searchParams.get("inbox");
    const focusConversation = url.searchParams.get("focusConversation") ?? undefined;
    const focusContact = url.searchParams.get("focusContact") ?? undefined;
    const result = await listConversationsPage(
      session.organizationId,
      viewer,
      {
        limit,
        offset,
        filter: filterParam && FILTERS.includes(filterParam) ? filterParam : "all",
        inbox: inboxParam && CHANNEL_ORDER.includes(inboxParam as Channel) ? (inboxParam as Channel) : "all",
        q: (url.searchParams.get("q") ?? "").slice(0, 100),
        stage: url.searchParams.get("stage") || "all",
        tag: url.searchParams.get("tag") || "all",
      },
      focusConversation || focusContact ? { conversationId: focusConversation, contactId: focusContact } : undefined
    );
    return Response.json(result);
  }

  const sinceParam = url.searchParams.get("since");
  const since = sinceParam ? new Date(sinceParam) : undefined;
  const conversations = await listConversations(
    session.organizationId,
    since && !Number.isNaN(since.getTime()) ? since : undefined,
    viewer
  );
  return Response.json({ conversations });
});

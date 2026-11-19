"use client";

import { useCallback, useRef, useState } from "react";
import type { Channel } from "@/lib/channels";
import type { ConversationDto } from "@/lib/types";

/** Cuántas conversaciones se piden por página. */
const PAGE_SIZE = 100;
/** Tope de lo que una recarga puede traer de golpe (coincide con el del servidor). */
const MAX_LOADED = 300;

export type InboxParams = {
  q: string;
  filter: "all" | "unread" | "mine" | "unassigned" | "overdue" | "window" | "ad" | "blocked";
  stage: string;
  tag: string;
  inbox: Channel | "all";
};

type InboxCounts = {
  all: number;
  unread: number;
  mine: number;
  unassigned: number;
  overdue: number;
  window: number;
  ad: number;
  blocked: number;
  perChannel: Partial<Record<Channel, number>>;
};

export type InboxPageData = {
  conversations: ConversationDto[];
  hasMore: boolean;
  counts: InboxCounts;
  stages: string[];
  tags: { id: string; name: string }[];
};

const DEFAULT_PARAMS: InboxParams = { q: "", filter: "all", stage: "all", tag: "all", inbox: "all" };

function toQuery(p: InboxParams, limit: number, offset: number): string {
  const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (p.q.trim()) qs.set("q", p.q.trim());
  if (p.filter !== "all") qs.set("filter", p.filter);
  if (p.stage !== "all") qs.set("stage", p.stage);
  if (p.tag !== "all") qs.set("tag", p.tag);
  if (p.inbox !== "all") qs.set("inbox", p.inbox);
  return qs.toString();
}

/**
 * Bandeja paginada: el servidor filtra, busca y cuenta; aquí solo se guarda la
 * página cargada. Una recarga (por un evento en vivo) vuelve a pedir TODO lo ya
 * cargado de una vez, para que el orden no se desfase, y las respuestas viejas
 * se descartan (`seq`) si mientras tanto cambió el filtro.
 */
export function useInboxList() {
  const [data, setData] = useState<InboxPageData | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const params = useRef<InboxParams>(DEFAULT_PARAMS);
  const loaded = useRef(0);
  const seq = useRef(0);
  const busyMore = useRef(false);

  const refetch = useCallback(async () => {
    const mine = ++seq.current;
    const limit = Math.min(Math.max(loaded.current, PAGE_SIZE), MAX_LOADED);
    const res = await fetch(`/api/conversations?${toQuery(params.current, limit, 0)}`).catch(() => null);
    if (!res?.ok || mine !== seq.current) return;
    const next = (await res.json()) as InboxPageData;
    if (mine !== seq.current) return;
    loaded.current = next.conversations.length;
    setData(next);
  }, []);

  const setParams = useCallback(
    (p: InboxParams) => {
      params.current = p;
      loaded.current = 0;
      void refetch();
    },
    [refetch]
  );

  const loadMore = useCallback(async () => {
    if (busyMore.current) return;
    busyMore.current = true;
    setLoadingMore(true);
    const mine = seq.current;
    try {
      const res = await fetch(`/api/conversations?${toQuery(params.current, PAGE_SIZE, loaded.current)}`).catch(() => null);
      if (!res?.ok || mine !== seq.current) return;
      const page = (await res.json()) as InboxPageData;
      if (mine !== seq.current) return;
      setData((prev) => {
        if (!prev) return page;
        const seen = new Set(prev.conversations.map((c) => c.id));
        const merged = [...prev.conversations, ...page.conversations.filter((c) => !seen.has(c.id))];
        loaded.current = merged.length;
        return { ...page, conversations: merged };
      });
    } finally {
      busyMore.current = false;
      setLoadingMore(false);
    }
  }, []);

  /** Una conversación concreta, sin filtros (enlaces directos y la que está abierta si el filtro la oculta). */
  const focus = useCallback(async (by: { conversationId?: string; contactId?: string }) => {
    const qs = new URLSearchParams({ limit: "1" });
    if (by.conversationId) qs.set("focusConversation", by.conversationId);
    if (by.contactId) qs.set("focusContact", by.contactId);
    const res = await fetch(`/api/conversations?${qs.toString()}`).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { conversations: ConversationDto[] };
    return body.conversations[0] ?? null;
  }, []);

  return { data, loadingMore, refetch, setParams, loadMore, focus };
}

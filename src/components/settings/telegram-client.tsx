"use client";

import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { ConnectedBanner } from "@/components/settings/connected-banner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Connection = {
  status: "connected" | "reconnect_required";
  botTokenLast4: string;
  botUsername: string | null;
} | null;

export function TelegramClient() {
  const [connection, setConnection] = useState<Connection>(null);
  const [botToken, setBotToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/telegram").catch(() => null);
    setLoading(false);
    if (!res?.ok) return;
    const data = (await res.json()) as { connection: Connection };
    setConnection(data.connection);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function connect() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/settings/telegram", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ botToken }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setError(body?.error?.message ?? "No se pudo conectar el bot");
      return;
    }
    setBotToken("");
    await refetch();
  }

  if (loading) return null;

  return (
    <div className="space-y-6">
      {connection && (
        <ConnectedBanner
          status={connection.status}
          title={<>Bot conectado: @{connection.botUsername ?? "?"}</>}
          detail={<>token ····{connection.botTokenLast4}</>}
          reconnectMessage="El token expiró o fue revocado — reconéctalo abajo."
        />
      )}
      <CollapsibleCard title={connection ? "Reconectar Telegram" : "Conectar Telegram"}>
          <div className="space-y-1.5">
            <Label htmlFor="tg-token">Token del bot (de @BotFather)</Label>
            <Input
              id="tg-token"
              type="password"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder="123456789:AAExampleToken..."
              autoComplete="off"
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button
            className="bg-[#229ED9] text-white hover:bg-[#229ED9]/90"
            disabled={saving || !botToken.trim()}
            onClick={connect}
          >
            <Send className="h-4 w-4" />
            {saving
              ? "Conectando…"
              : connection
                ? "Reconectar Telegram"
                : "Conectar Telegram"}
          </Button>
      </CollapsibleCard>
    </div>
  );
}

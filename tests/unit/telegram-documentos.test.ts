import { afterEach, describe, expect, it, vi } from "vitest";
import { sendTelegramMedia } from "@/server/telegram/client";

afterEach(() => vi.restoreAllMocks());

describe("sendTelegramMedia", () => {
  it("manda un PDF con sendDocument y el campo document", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }), { status: 200 })
    );
    const res = await sendTelegramMedia(
      "123:ABC",
      "999",
      "document",
      { data: Buffer.from("%PDF-1.4"), mimeType: "application/pdf", fileName: "guia.pdf" },
      "Aquí tienes la guía"
    );
    expect(res.message_id).toBe(7);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/bot123:ABC/sendDocument");
    const form = (init as RequestInit).body as FormData;
    expect(form.get("chat_id")).toBe("999");
    expect(form.get("caption")).toBe("Aquí tienes la guía");
    expect((form.get("document") as File).name).toBe("guia.pdf");
  });
});

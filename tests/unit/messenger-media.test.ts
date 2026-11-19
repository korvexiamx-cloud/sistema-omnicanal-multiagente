import { afterEach, describe, expect, it, vi } from "vitest";
import { MetaApiError } from "@/lib/meta/client";
import { describeMetaError, sendMessengerMedia } from "@/server/messenger/send";

vi.mock("@/lib/env", () => ({
  getEnv: () => ({ META_GRAPH_BASE_URL: "https://graph.test", META_GRAPH_API_VERSION: "v21.0" }),
}));

const credentials = { source: "meta", token: "tok", pageId: "page1" } as never;
const file = { data: Buffer.from("jpegbytes"), mimeType: "image/jpeg", fileName: "a.jpg" };

afterEach(() => vi.unstubAllGlobals());

describe("sendMessengerMedia", () => {
  it("sube el archivo directo (multipart) y no usa la URL si sale bien", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.body).toBeInstanceOf(FormData);
      const form = init.body as FormData;
      expect(form.get("filedata")).toBeInstanceOf(Blob);
      expect(JSON.parse(String(form.get("recipient")))).toEqual({ id: "psid1" });
      return new Response(JSON.stringify({ recipient_id: "psid1", message_id: "mid.1" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await sendMessengerMedia({
      credentials,
      recipient: "psid1",
      kind: "image",
      mediaUrl: "https://x/y",
      file,
    });
    expect(res.platformMessageId).toBe("mid.1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("si la subida directa falla, cae a la URL pública", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "(#100) Upload failed", code: 100 } }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message_id: "mid.2" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await sendMessengerMedia({
      credentials,
      recipient: "psid1",
      kind: "image",
      mediaUrl: "https://x/y",
      file,
    });
    expect(res.platformMessageId).toBe("mid.2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const second = fetchMock.mock.calls[1]![1] as RequestInit;
    expect(JSON.parse(String(second.body)).message.attachment.payload.url).toBe("https://x/y");
  });
});

describe("describeMetaError", () => {
  it("incluye código, subcódigo y fbtrace_id", () => {
    const err = new MetaApiError("(#100) Upload failed", {
      status: 400,
      code: 100,
      details: { error: { error_subcode: 2018047, fbtrace_id: "ABC" } },
    });
    expect(describeMetaError(err)).toBe("(#100) Upload failed · http 400 · code 100 · subcode 2018047 · fbtrace_id ABC");
  });
});

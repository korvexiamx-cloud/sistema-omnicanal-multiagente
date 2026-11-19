import { describe, expect, it } from "vitest";
import { isOwnReplyEcho, parseInstagramApiComments } from "@/server/comments/sync-instagram";

const base = { mediaId: "MEDIA_1", igUserId: "IG_1", ownUsername: "example_user" };

describe("parseInstagramApiComments", () => {
  it("convierte un comentario de otra cuenta", () => {
    const out = parseInstagramApiComments({
      ...base,
      data: {
        data: [
          {
            id: "C1",
            text: "Hola",
            username: "laardillamaestra",
            from: { id: "IG_9", username: "laardillamaestra" },
            timestamp: "2026-09-21T10:00:00+0000",
          },
        ],
      },
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      channel: "instagram",
      routeKey: "IG_1",
      externalId: "C1",
      postId: "MEDIA_1",
      parentExternalId: null,
      authorId: "IG_9",
      authorName: "laardillamaestra",
      text: "Hola",
    });
    expect(out[0]!.commentedAt.toISOString()).toBe("2026-09-21T10:00:00.000Z");
  });

  it("descarta lo que comenta el propio negocio, por id o por usuario", () => {
    const out = parseInstagramApiComments({
      ...base,
      data: {
        data: [
          { id: "C1", text: "mío por id", from: { id: "IG_1" } },
          { id: "C2", text: "mío por usuario", username: "example_user" },
          { id: "C3", text: "de otra persona", username: "alguien", from: { id: "IG_7" } },
        ],
      },
    });
    expect(out.map((c) => c.externalId)).toEqual(["C3"]);
  });

  it("incluye las respuestas anidadas apuntando al comentario padre", () => {
    const out = parseInstagramApiComments({
      ...base,
      data: {
        data: [
          {
            id: "C1",
            text: "¿Precio?",
            username: "ana",
            replies: {
              data: [
                { id: "C2", text: "Gracias", username: "example_user" },
                { id: "C3", text: "¿Y envíos?", username: "ana" },
              ],
            },
          },
        ],
      },
    });
    expect(out.map((c) => [c.externalId, c.parentExternalId])).toEqual([
      ["C1", null],
      ["C3", "C1"],
    ]);
  });

  it("tolera respuestas vacías, malformadas o sin texto", () => {
    expect(parseInstagramApiComments({ ...base, data: null })).toEqual([]);
    expect(parseInstagramApiComments({ ...base, data: { data: "x" } })).toEqual([]);
    expect(parseInstagramApiComments({ ...base, data: { data: [{ id: "C1" }, null, { text: "sin id" }] } })).toEqual([]);
  });
});

describe("isOwnReplyEcho", () => {
  const sent = new Map([["C1", "¡Hola! Gracias por escribir 😊"]]);

  it("reconoce la respuesta propia por el texto guardado en el comentario padre", () => {
    expect(isOwnReplyEcho({ parentExternalId: "C1", text: "¡Hola! Gracias por escribir 😊" }, sent)).toBe(true);
    expect(isOwnReplyEcho({ parentExternalId: "C1", text: "  ¡Hola! Gracias por escribir 😊 " }, sent)).toBe(true);
  });

  it("no toca la respuesta de un cliente ni los comentarios de primer nivel", () => {
    expect(isOwnReplyEcho({ parentExternalId: "C1", text: "¿Y el precio?" }, sent)).toBe(false);
    expect(isOwnReplyEcho({ parentExternalId: "C9", text: "¡Hola! Gracias por escribir 😊" }, sent)).toBe(false);
    expect(isOwnReplyEcho({ parentExternalId: null, text: "¡Hola! Gracias por escribir 😊" }, sent)).toBe(false);
  });
});

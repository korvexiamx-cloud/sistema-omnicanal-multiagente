import { describe, expect, it } from "vitest";
import { parseMetaComments } from "@/server/comments/parse";

/** Payloads de ejemplo con la forma que documenta Meta. */
const fbComment = (over: Record<string, unknown> = {}) => ({
  object: "page",
  entry: [
    {
      id: "PAGE_1",
      time: 1_700_000_000,
      changes: [
        {
          field: "feed",
          value: {
            item: "comment",
            verb: "add",
            comment_id: "POST_1_CMT_1",
            post_id: "POST_1",
            parent_id: "POST_1",
            from: { id: "USER_9", name: "María López" },
            message: "¿Cuánto cuesta?",
            created_time: 1_700_000_100,
            ...over,
          },
        },
      ],
    },
  ],
});

describe("parseMetaComments · Facebook", () => {
  it("lee un comentario nuevo de primer nivel", () => {
    const [c] = parseMetaComments(fbComment());
    expect(c).toMatchObject({
      channel: "facebook",
      routeKey: "PAGE_1",
      externalId: "POST_1_CMT_1",
      postId: "POST_1",
      parentExternalId: null,
      authorId: "USER_9",
      authorName: "María López",
      text: "¿Cuánto cuesta?",
    });
    expect(c!.commentedAt.getTime()).toBe(1_700_000_100 * 1000);
  });

  it("una respuesta a otro comentario guarda el comentario padre", () => {
    const [c] = parseMetaComments(fbComment({ parent_id: "POST_1_CMT_0" }));
    expect(c!.parentExternalId).toBe("POST_1_CMT_0");
  });

  it("editar o borrar un comentario no crea uno nuevo", () => {
    expect(parseMetaComments(fbComment({ verb: "edited" }))).toEqual([]);
    expect(parseMetaComments(fbComment({ verb: "remove" }))).toEqual([]);
  });

  it("ignora reacciones y otros elementos del feed", () => {
    expect(parseMetaComments(fbComment({ item: "reaction" }))).toEqual([]);
  });

  it("ignora un comentario sin texto (solo foto o sticker)", () => {
    expect(parseMetaComments(fbComment({ message: undefined }))).toEqual([]);
  });
});

describe("parseMetaComments · Instagram", () => {
  const ig = {
    object: "instagram",
    entry: [
      {
        id: "IG_1",
        time: 1_700_000_500,
        changes: [
          {
            field: "comments",
            value: {
              id: "IGC_1",
              text: "Me interesa 🙌",
              from: { id: "IGU_7", username: "laardillamaestra" },
              media: { id: "MEDIA_3", media_product_type: "FEED" },
              parent_id: "IGC_0",
            },
          },
        ],
      },
    ],
  };

  it("lee un comentario de Instagram", () => {
    const [c] = parseMetaComments(ig);
    expect(c).toMatchObject({
      channel: "instagram",
      routeKey: "IG_1",
      externalId: "IGC_1",
      postId: "MEDIA_3",
      parentExternalId: "IGC_0",
      authorId: "IGU_7",
      authorName: "laardillamaestra",
      text: "Me interesa 🙌",
    });
  });

  it("no confunde campos: un `feed` dentro de un payload de Instagram se ignora", () => {
    const wrong = { ...ig, entry: [{ ...ig.entry[0]!, changes: [{ field: "feed", value: {} }] }] };
    expect(parseMetaComments(wrong)).toEqual([]);
  });
});

describe("parseMetaComments · robustez", () => {
  it("payloads vacíos o de mensajes no fallan", () => {
    expect(parseMetaComments(null)).toEqual([]);
    expect(parseMetaComments({})).toEqual([]);
    expect(parseMetaComments({ object: "page", entry: [{ id: "P", messaging: [] }] })).toEqual([]);
  });
});

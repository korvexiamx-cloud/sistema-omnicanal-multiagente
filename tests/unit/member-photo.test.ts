import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MemberPhotoError, processMemberPhoto } from "@/server/team/photos";

async function png(w: number, h: number) {
  return sharp({
    create: { width: w, height: h, channels: 3, background: "#336699" },
  })
    .png()
    .toBuffer();
}

describe("processMemberPhoto", () => {
  it("reduce a un JPEG cuadrado de 256 px en data-URL", async () => {
    const out = await processMemberPhoto(await png(800, 400));
    expect(out.startsWith("data:image/jpeg;base64,")).toBe(true);
    const meta = await sharp(
      Buffer.from(out.split(",")[1] ?? "", "base64"),
    ).metadata();
    expect([meta.width, meta.height]).toEqual([256, 256]);
  });

  it("rechaza lo que no es imagen", async () => {
    await expect(processMemberPhoto(Buffer.from("hola"))).rejects.toBeInstanceOf(
      MemberPhotoError,
    );
  });

  it("rechaza archivos de más de 2 MB", async () => {
    await expect(
      processMemberPhoto(Buffer.alloc(2 * 1024 * 1024 + 1)),
    ).rejects.toBeInstanceOf(MemberPhotoError);
  });
});

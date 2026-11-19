import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { contactPhotoUrl } from "@/lib/contact-photo";
import { downloadProfileImage } from "@/server/inbox/profile-photo";
import { toAvatarWebp } from "@/server/contacts/photo";

async function png(w: number, h: number) {
  return sharp({ create: { width: w, height: h, channels: 3, background: "#3366cc" } }).png().toBuffer();
}

describe("fotos de contacto", () => {
  it("reduce cualquier imagen a un webp cuadrado de 128 px", async () => {
    const out = await toAvatarWebp(await png(800, 400));
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 128, height: 128 });
    expect(out.byteLength).toBeLessThan(10_000);
  });

  it("no es una imagen → lanza (el llamador se queda con iniciales)", async () => {
    await expect(toAvatarWebp(Buffer.from("<html>no soy imagen</html>"))).rejects.toBeTruthy();
  });

  it("solo descarga de los CDN de Meta por https", async () => {
    expect(await downloadProfileImage("http://scontent.fbcdn.net/x.jpg")).toBeNull();
    expect(await downloadProfileImage("https://169.254.169.254/latest/meta-data")).toBeNull();
    expect(await downloadProfileImage("https://evil.example.com/a.jpg")).toBeNull();
    expect(await downloadProfileImage("no es url")).toBeNull();
  });

  it("la URL pública lleva la versión; sin foto no hay URL", () => {
    expect(contactPhotoUrl({ id: "ct_1", photoPath: null, photoUpdatedAt: null })).toBeNull();
    expect(
      contactPhotoUrl({ id: "ct_1", photoPath: "ct_1.webp", photoUpdatedAt: new Date(1234) })
    ).toBe("/api/contacts/ct_1/photo?v=1234");
  });
});

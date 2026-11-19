import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/meta/client", async (orig) => {
  const mod = await orig<typeof import("@/lib/meta/client")>();
  return { ...mod, graphRequest: vi.fn() };
});

import { graphRequest } from "@/lib/meta/client";
import { fetchMessengerProfile } from "@/server/messenger/send";

const creds = { source: "meta", token: "t" } as never;

afterEach(() => vi.clearAllMocks());

describe("fetchMessengerProfile", () => {
  it("trae nombre y foto en una sola consulta", async () => {
    vi.mocked(graphRequest).mockResolvedValue({ first_name: "Ana", last_name: "Ruiz", profile_pic: "https://x/p.jpg" });
    const r = await fetchMessengerProfile(creds, "123");
    expect(r).toEqual({ name: "Ana Ruiz", picUrl: "https://x/p.jpg", error: null });
    expect(graphRequest).toHaveBeenCalledTimes(1);
  });

  it("si Meta rechaza, devuelve vacío sin lanzar", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(graphRequest).mockRejectedValue(new Error("(#100) permiso"));
    expect(await fetchMessengerProfile(creds, "123")).toEqual({
      name: null,
      picUrl: null,
      // Sin lanzar y con el motivo, para el log y para el botón «Actualizar nombre y foto».
      error: "No se pudo consultar el perfil en Meta.",
    });
  });

});

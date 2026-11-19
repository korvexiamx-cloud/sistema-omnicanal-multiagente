import { describe, expect, it } from "vitest";
import { conversationAutomation } from "@/lib/conversation-automation";

const base = { aiEnabled: true, handoffAt: null, followupsPausedAt: null };

describe("IA y seguimientos de una conversación (la misma regla del panel de detalles)", () => {
  it("todo activo: IA activa y seguimientos activos", () => {
    const s = conversationAutomation(base);
    expect(s.ai).toBe(true);
    expect(s.followups).toBe(true);
    expect(s.aiLabel).toBe("IA activa");
    expect(s.followupsLabel).toBe("Seguim. activos");
  });

  it("IA apagada en la conversación: en pausa", () => {
    const s = conversationAutomation({ ...base, aiEnabled: false });
    expect(s.ai).toBe(false);
    expect(s.aiLabel).toBe("IA en pausa");
    expect(s.aiTitle).toMatch(/apagada/);
  });

  it("atención humana en curso: la IA está en pausa aunque no esté apagada", () => {
    const s = conversationAutomation({ ...base, handoffAt: "2026-10-08T18:00:00.000Z" });
    expect(s.ai).toBe(false);
    expect(s.aiTitle).toMatch(/atención humana/);
  });

  it("seguimientos pausados: lo dice y explica por qué puede ser", () => {
    const s = conversationAutomation({ ...base, followupsPausedAt: "2026-10-08T18:00:00.000Z" });
    expect(s.followups).toBe(false);
    expect(s.followupsLabel).toBe("Seguim. en pausa");
    expect(s.followupsTitle).toMatch(/dijo no|evaluando/);
  });

  it("con atención humana los seguimientos se muestran en pausa (el sistema no los manda)", () => {
    const s = conversationAutomation({ ...base, handoffAt: "2026-10-08T18:00:00.000Z" });
    expect(s.ai).toBe(false);
    expect(s.followups).toBe(false);
    expect(s.followupsLabel).toBe("Seguim. en pausa");
    expect(s.followupsTitle).toMatch(/atención humana/);
  });

  it("con la IA apagada en la conversación tampoco se mandan seguimientos", () => {
    const s = conversationAutomation({ aiEnabled: false, handoffAt: null, followupsPausedAt: null });
    expect(s.ai).toBe(false);
    expect(s.followups).toBe(false);
    expect(s.followupsLabel).toBe("Seguim. en pausa");
  });

  it("una pausa manual conserva su explicación aunque también haya atención humana", () => {
    const s = conversationAutomation({
      aiEnabled: true,
      handoffAt: "2026-10-08T18:00:00.000Z",
      followupsPausedAt: "2026-10-08T18:00:00.000Z",
    });
    expect(s.followups).toBe(false);
    expect(s.followupsTitle).toMatch(/dijo no|evaluando/);
  });

  it("por correo no hay seguimientos: no se muestra ese estado", () => {
    const s = conversationAutomation({ ...base, channel: "email" });
    expect(s.followups).toBeNull();
    expect(s.followupsLabel).toBeNull();
    expect(s.followupsTitle).toBeNull();
    expect(s.ai).toBe(true);
  });
});

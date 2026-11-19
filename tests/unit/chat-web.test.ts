import { describe, expect, it } from "vitest";
import {
  cleanVisitorName,
  cleanVisitorText,
  embedSnippet,
  isValidVisitorId,
  normalizeOrigin,
  originAllowed,
  parseOrigins,
} from "@/lib/webchat";
import { CHANNEL_ORDER } from "@/lib/channels";
import { capabilitiesFor, textFits } from "@/server/channels/capabilities";

describe("Chat web", () => {
  it("es un canal del catálogo, sin ventana de servicio y con archivos del negocio", () => {
    expect(CHANNEL_ORDER).toContain("webchat");
    const caps = capabilitiesFor("webchat");
    expect(caps.windowMs).toBeNull();
    expect(caps.outboundMedia).toBe(true);
    expect(textFits("webchat", "hola")).toBe(true);
    expect(textFits("webchat", "x".repeat(5000))).toBe(false);
  });

  it("solo acepta llaves de visitante de 32 hex", () => {
    expect(isValidVisitorId("a".repeat(32))).toBe(true);
    expect(isValidVisitorId("A".repeat(32))).toBe(false);
    expect(isValidVisitorId("abc")).toBe(false);
    expect(isValidVisitorId(null)).toBe(false);
  });

  it("limpia el texto y el nombre del visitante", () => {
    expect(cleanVisitorText("  hola\u0000 mundo  ")).toBe("hola mundo");
    expect(cleanVisitorText("   ")).toBeNull();
    expect(cleanVisitorText(5)).toBeNull();
    expect(cleanVisitorText("a".repeat(5000))?.length).toBe(2000);
    expect(cleanVisitorName("  Ana <b>López</b> ")).toBe("Ana bLópez/b");
    expect(cleanVisitorName("")).toBeNull();
  });

  it("normaliza los orígenes permitidos", () => {
    expect(normalizeOrigin("Mi-Sitio.com/ruta?x=1")).toBe("https://mi-sitio.com");
    expect(normalizeOrigin("http://localhost:3000/")).toBe("http://localhost:3000");
    expect(normalizeOrigin("javascript:alert(1)")).toBeNull();
    expect(normalizeOrigin("")).toBeNull();
    expect(parseOrigins("https://a.com\nhttps://a.com, b.com;  ftp://x")).toEqual(["https://a.com", "https://b.com"]);
  });

  it("decide en qué páginas puede verse el chat", () => {
    expect(originAllowed([], null)).toBe(true);
    expect(originAllowed(["https://a.com"], null)).toBe(false);
    expect(originAllowed(["https://a.com"], "https://a.com")).toBe(true);
    expect(originAllowed(["https://a.com"], "https://www.a.com")).toBe(true);
    expect(originAllowed(["https://www.a.com"], "https://a.com")).toBe(true);
    expect(originAllowed(["https://a.com"], "https://evil.com")).toBe(false);
    expect(originAllowed(["https://a.com"], "http://a.com")).toBe(false);
  });

  it("arma el código para pegar", () => {
    expect(embedSnippet("https://crm.x.com/", "k".repeat(32))).toBe(
      `<script src="https://crm.x.com/webchat.js" data-key="${"k".repeat(32)}" async></script>`
    );
  });
});

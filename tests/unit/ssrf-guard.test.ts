import { describe, expect, it } from "vitest";
import { webhookUrlProblem } from "@/server/automations/webhook";
import { assertPublicHost, ExtractError } from "@/server/kb/extract";

/**
 * La guardia anti-SSRF es UNA (`assertPublicHost`) y la usan el conocimiento (URL, NocoDB), el Catálogo (enlace a
 * una imagen), los servidores MCP, los adjuntos de Instagram/Messenger y el webhook de salida. Sin DNS: solo IP
 * literales y nombres locales, que se resuelven sin red.
 */
const PRIVATE = ["127.0.0.1", "10.0.0.5", "172.16.3.4", "172.31.255.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd12::1", "fe80::1", "localhost", "db.internal", "pc.local", "app.localhost"];
const PUBLIC_IPS = ["8.8.8.8", "1.1.1.1", "217.15.171.61", "2606:4700::1111"];

describe("guardia de hosts públicos", () => {
  it("rechaza redes privadas, loopback, link-local, CGNAT y nombres locales", async () => {
    for (const h of PRIVATE) await expect(assertPublicHost(h), h).rejects.toBeInstanceOf(ExtractError);
  });

  it("deja pasar IP públicas", async () => {
    for (const h of PUBLIC_IPS) await expect(assertPublicHost(h), h).resolves.toBeUndefined();
  });
});

describe("URL del webhook de salida", () => {
  it("solo http(s) hacia un host público", async () => {
    expect(await webhookUrlProblem("ftp://example.com/x")).toMatch(/http/);
    expect(await webhookUrlProblem("no es url")).toMatch(/no es válida/);
    expect(await webhookUrlProblem("http://localhost:3000/hook")).toMatch(/local/);
    expect(await webhookUrlProblem("http://10.0.0.2/hook")).toMatch(/privad/);
    expect(await webhookUrlProblem("http://169.254.169.254/latest/meta-data")).toMatch(/privad/);
    expect(await webhookUrlProblem("https://8.8.8.8/hook")).toBeNull();
  });
});

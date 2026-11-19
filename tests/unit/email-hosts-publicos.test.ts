import { describe, expect, it } from "vitest";
import { assertMailHostsPublic, EmailError } from "@/server/email/client";

describe("correo: los servidores IMAP/SMTP deben ser públicos", () => {
  it.each(["127.0.0.1", "10.0.0.5", "192.168.1.20", "169.254.169.254", "localhost", "db.internal", "[::1]"])("rechaza %s", async (host) => {
    await expect(assertMailHostsPublic({ imapHost: host, smtpHost: "8.8.8.8" })).rejects.toBeInstanceOf(EmailError);
    await expect(assertMailHostsPublic({ imapHost: "8.8.8.8", smtpHost: host })).rejects.toBeInstanceOf(EmailError);
  });

  it("acepta una IP pública", async () => {
    await expect(assertMailHostsPublic({ imapHost: "8.8.8.8", smtpHost: "1.1.1.1" })).resolves.toBeUndefined();
  });
});

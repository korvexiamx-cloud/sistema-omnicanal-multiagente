import { createHmac, timingSafeEqual } from "node:crypto";

/** Verifica la firma `Stripe-Signature` (HMAC-SHA256 de «t.cuerpo») con tolerancia de 5 min. PURA. */
export function verifyStripeSignature(secret: string | null, raw: string, header: string | null, nowMs = Date.now()): boolean {
  if (!secret || !header) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || sigs.length === 0 || !Number.isFinite(Number(t)) || Math.abs(nowMs / 1000 - Number(t)) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  return sigs.some((s) => {
    const b = Buffer.from(s);
    return b.length === expected.length && timingSafeEqual(b, expected);
  });
}

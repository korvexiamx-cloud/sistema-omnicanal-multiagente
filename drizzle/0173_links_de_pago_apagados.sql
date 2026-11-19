-- Los agentes NUEVOS nacen con los links de pago APAGADOS (la gente paga dentro de su cuenta). Los agentes que ya existen conservan lo que tenían (hoy encendido), para no quitarle el cobro por chat a nadie sin avisar. Idempotente.
-- Reversa manual: ALTER TABLE "agent_profile" ALTER COLUMN "payment_links_enabled" SET DEFAULT true;
ALTER TABLE "agent_profile" ALTER COLUMN "payment_links_enabled" SET DEFAULT false;

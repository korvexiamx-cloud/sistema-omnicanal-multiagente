-- Solicitudes de cuenta: alta con aprobación manual del súper-admin. Tabla nueva y global (no pertenece a ninguna organización): nada cambia para nadie.
-- La cuenta NO existe hasta que la persona activa su enlace; hasta entonces no hay usuario ni organización. Idempotente.
-- Reversa manual: DROP TABLE "signup_request";
CREATE TABLE IF NOT EXISTS "signup_request" (
  "id" text PRIMARY KEY NOT NULL,
  "business_name" text NOT NULL,
  "owner_name" text NOT NULL,
  "email" text NOT NULL,
  "phone" text NOT NULL,
  "business_kind" text NOT NULL,
  "website" text,
  "description" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending_verification',
  "email_verified_at" timestamp,
  "verify_code_hash" text,
  "verify_code_expires_at" timestamp,
  "verify_attempts" integer NOT NULL DEFAULT 0,
  "risk_flags" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "risk_level" text NOT NULL DEFAULT 'low',
  "terms_accepted_at" timestamp NOT NULL,
  "ip_hash" text,
  "rejection_reason" text,
  "reviewed_by" text,
  "reviewed_at" timestamp,
  "activation_token_hash" text,
  "activation_expires_at" timestamp,
  "organization_id" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "signup_request_status_idx" ON "signup_request" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "signup_request_email_idx" ON "signup_request" ("email");

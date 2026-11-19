-- Canal de Correo (IMAP/SMTP): una casilla por organización. Tabla nueva y vacía: no cambia nada existente.
-- Los canales de contacto/conversación son columnas de texto sin restricción en BD ("email" no requiere ALTER).
-- Reversa manual: DROP TABLE email_credentials;
CREATE TABLE IF NOT EXISTS "email_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"address" text NOT NULL,
	"display_name" text,
	"imap_host" text NOT NULL,
	"imap_port" integer DEFAULT 993 NOT NULL,
	"imap_secure" boolean DEFAULT true NOT NULL,
	"smtp_host" text NOT NULL,
	"smtp_port" integer DEFAULT 465 NOT NULL,
	"smtp_secure" boolean DEFAULT true NOT NULL,
	"username" text NOT NULL,
	"password_cipher" text NOT NULL,
	"password_iv" text NOT NULL,
	"password_tag" text NOT NULL,
	"last_uid" integer,
	"uid_validity" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"last_error" text,
	"last_polled_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "email_credentials" ADD CONSTRAINT "email_credentials_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_credentials_org_uq" ON "email_credentials" USING btree ("organization_id");

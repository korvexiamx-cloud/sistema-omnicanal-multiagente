CREATE TABLE "audio_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"api_key_cipher" text NOT NULL,
	"api_key_iv" text NOT NULL,
	"api_key_tag" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "voice_notes_enabled" boolean;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "voice_notes_fallback_text" text;--> statement-breakpoint
ALTER TABLE "audio_credentials" ADD CONSTRAINT "audio_credentials_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "audio_credentials_org_uq" ON "audio_credentials" USING btree ("organization_id");
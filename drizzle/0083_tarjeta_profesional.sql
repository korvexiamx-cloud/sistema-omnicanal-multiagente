-- 023 Registro de tarjetas del profesional enviadas. Solo crea una tabla nueva.
-- Reversa manual: DROP TABLE professional_card_sent;
CREATE TABLE "professional_card_sent" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"professional_id" text NOT NULL,
	"trigger" text NOT NULL,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "professional_card_sent" ADD CONSTRAINT "professional_card_sent_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_card_sent" ADD CONSTRAINT "professional_card_sent_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_card_sent" ADD CONSTRAINT "professional_card_sent_professional_id_agenda_professional_id_fk" FOREIGN KEY ("professional_id") REFERENCES "public"."agenda_professional"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "professional_card_sent_conv_pro_uq" ON "professional_card_sent" USING btree ("conversation_id","professional_id");
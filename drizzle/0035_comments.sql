CREATE TABLE "comment" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"channel" text NOT NULL,
	"external_id" text NOT NULL,
	"post_id" text,
	"parent_external_id" text,
	"author_id" text,
	"author_name" text,
	"text" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"reply_text" text,
	"replied_at" timestamp,
	"replied_by_user_id" text,
	"commented_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "comment_org_channel_ext_uq" ON "comment" USING btree ("organization_id","channel","external_id");--> statement-breakpoint
CREATE INDEX "comment_org_status_idx" ON "comment" USING btree ("organization_id","status","commented_at");
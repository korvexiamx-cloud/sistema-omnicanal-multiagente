CREATE TABLE "platform_setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value_cipher" text NOT NULL,
	"value_iv" text NOT NULL,
	"value_tag" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "booking" ADD COLUMN "reminders_sent" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "reminders" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "calendar_settings" SET "reminders" = (
  SELECT COALESCE(jsonb_agg(r.item ORDER BY r.mins DESC), '[]'::jsonb) FROM (
    SELECT 4320 AS mins, jsonb_build_object('id', 'rem_3d', 'minutesBefore', 4320, 'message', "reminder_3d_message", 'templateId', "reminder_3d_template_id") AS item WHERE "reminder_3d_message" IS NOT NULL OR "reminder_3d_template_id" IS NOT NULL OR "reminders_enabled"
    UNION ALL
    SELECT 1440, jsonb_build_object('id', 'rem_1d', 'minutesBefore', 1440, 'message', "reminder_1d_message", 'templateId', "reminder_1d_template_id") WHERE "reminder_1d_message" IS NOT NULL OR "reminder_1d_template_id" IS NOT NULL OR "reminders_enabled"
    UNION ALL
    SELECT 60, jsonb_build_object('id', 'rem_1h', 'minutesBefore', 60, 'message', "reminder_1h_message", 'templateId', "reminder_1h_template_id") WHERE "reminder_1h_message" IS NOT NULL OR "reminder_1h_template_id" IS NOT NULL OR "reminders_enabled"
  ) r
);--> statement-breakpoint
UPDATE "booking" SET "reminders_sent" = to_jsonb(array_remove(ARRAY[
  CASE WHEN "reminder_3d_sent_at" IS NOT NULL THEN 'rem_3d' END,
  CASE WHEN "reminder_1d_sent_at" IS NOT NULL THEN 'rem_1d' END,
  CASE WHEN "reminder_1h_sent_at" IS NOT NULL THEN 'rem_1h' END
], NULL))
WHERE "reminder_3d_sent_at" IS NOT NULL OR "reminder_1d_sent_at" IS NOT NULL OR "reminder_1h_sent_at" IS NOT NULL;

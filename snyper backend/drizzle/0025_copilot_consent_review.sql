ALTER TYPE "public"."activity_kind" ADD VALUE 'COPILOT_REPORT_OPENED';--> statement-breakpoint
CREATE TABLE "copilot_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "copilot_report_message_unique" UNIQUE("message_id")
);
--> statement-breakpoint
ALTER TABLE "copilot_chats" ADD COLUMN "carried_from" uuid;--> statement-breakpoint
ALTER TABLE "copilot_reports" ADD CONSTRAINT "copilot_reports_chat_owner_fk" FOREIGN KEY ("user_id","chat_id") REFERENCES "public"."copilot_chats"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_reports" ADD CONSTRAINT "copilot_reports_message_fk" FOREIGN KEY ("chat_id","message_id") REFERENCES "public"."copilot_messages"("chat_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "copilot_reports_created_idx" ON "copilot_reports" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "copilot_chats_carried_from_idx" ON "copilot_chats" USING btree ("carried_from");
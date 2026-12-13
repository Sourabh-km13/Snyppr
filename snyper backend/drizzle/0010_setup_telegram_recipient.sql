ALTER TABLE "setup_telegram_alerts" ADD COLUMN "recipient_chat_id" bigint;--> statement-breakpoint
CREATE INDEX "setup_telegram_due_idx" ON "setup_telegram_alerts" USING btree ("state","updated_at");
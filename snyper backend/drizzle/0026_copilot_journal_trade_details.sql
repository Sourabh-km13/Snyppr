CREATE TYPE "public"."copilot_journal_market" AS ENUM('spot', 'perps', 'options', 'memes', 'defi');--> statement-breakpoint
ALTER TABLE "copilot_journal" ADD COLUMN "market" "copilot_journal_market";--> statement-breakpoint
ALTER TABLE "copilot_journal" ADD COLUMN "risk_multiple" numeric(8, 3);--> statement-breakpoint
CREATE INDEX "copilot_credit_owner_source_idx" ON "copilot_credit_events" USING btree ("user_id","source_id");

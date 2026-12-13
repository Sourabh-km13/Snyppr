ALTER TABLE "trade_setups" ADD COLUMN "released_at" timestamp with time zone;--> statement-breakpoint
UPDATE "trade_setups" SET "released_at" = "published_at" WHERE "explanation" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD CONSTRAINT "trade_setups_release_requires_analysis" CHECK ("trade_setups"."released_at" IS NULL OR "trade_setups"."explanation" IS NOT NULL);

ALTER TABLE "setup_checks" ADD COLUMN "wait_id" uuid;--> statement-breakpoint
CREATE INDEX "setup_checks_wait_unlock" ON "setup_checks" USING btree ("user_id","wait_id") WHERE "setup_checks"."wait_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_checks" ADD CONSTRAINT "setup_checks_one_signal" CHECK ("setup_checks"."setup_id" IS NULL OR "setup_checks"."wait_id" IS NULL);--> statement-breakpoint
INSERT INTO "setup_unlocks" ("user_id", "setup_id")
SELECT DISTINCT "user_id", "setup_id" FROM "setup_checks" WHERE "setup_id" IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE TYPE "public"."copilot_job_state" AS ENUM('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');--> statement-breakpoint
CREATE TABLE "copilot_chats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "copilot_chats_owner_id_unique" UNIQUE("user_id","id")
);
--> statement-breakpoint
CREATE TABLE "copilot_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"state" "copilot_job_state" DEFAULT 'QUEUED' NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_epoch" integer DEFAULT 0 NOT NULL,
	"lease_expires_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "copilot_jobs_lease_epoch_check" CHECK ("copilot_jobs"."lease_epoch" >= 0),
	CONSTRAINT "copilot_jobs_lifecycle_check" CHECK (
    ("copilot_jobs"."state" = 'QUEUED' AND "copilot_jobs"."lease_expires_at" IS NULL AND "copilot_jobs"."completed_at" IS NULL)
    OR ("copilot_jobs"."state" = 'RUNNING' AND "copilot_jobs"."lease_expires_at" IS NOT NULL AND "copilot_jobs"."completed_at" IS NULL)
    OR ("copilot_jobs"."state" IN ('SUCCEEDED', 'FAILED') AND "copilot_jobs"."lease_expires_at" IS NULL AND "copilot_jobs"."completed_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "copilot_chats" ADD CONSTRAINT "copilot_chats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_jobs" ADD CONSTRAINT "copilot_jobs_chat_owner_fk" FOREIGN KEY ("user_id","chat_id") REFERENCES "public"."copilot_chats"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "copilot_chats_owner_created_idx" ON "copilot_chats" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "copilot_jobs_active_chat_idx" ON "copilot_jobs" USING btree ("chat_id") WHERE "copilot_jobs"."state" IN ('QUEUED', 'RUNNING');--> statement-breakpoint
CREATE INDEX "copilot_jobs_queued_idx" ON "copilot_jobs" USING btree ("available_at","id") WHERE "copilot_jobs"."state" = 'QUEUED';--> statement-breakpoint
CREATE INDEX "copilot_jobs_expired_lease_idx" ON "copilot_jobs" USING btree ("lease_expires_at") WHERE "copilot_jobs"."state" = 'RUNNING';--> statement-breakpoint
INSERT INTO "features" ("key") VALUES ('ai_copilot') ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "plan_features" ("plan_code", "feature_key", "enabled")
SELECT "code", 'ai_copilot', true FROM "plans" WHERE "code" IN ('FREE', 'STANDARD', 'PREMIUM')
ON CONFLICT DO NOTHING;

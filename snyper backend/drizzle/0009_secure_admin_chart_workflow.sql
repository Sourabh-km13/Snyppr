CREATE TABLE "admin_authenticators" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"public_key" text NOT NULL,
	"counter" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_challenges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"challenge" text NOT NULL,
	"enrollment_hash" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_enrollments" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setup_actions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"setup_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"action" text NOT NULL,
	"request_hash" text NOT NULL,
	"previous_version" integer NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setup_analysis_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"setup_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"model" text,
	"outcome" text NOT NULL,
	"latency_ms" integer,
	"input_tokens" integer,
	"output_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setup_analysis_jobs" (
	"setup_id" uuid PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'PENDING' NOT NULL,
	"context" jsonb,
	"context_hash" text,
	"prompt_version" text NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"lease_id" uuid,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "admin_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "admin_activity_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "venue" text DEFAULT 'BINANCE' NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "market_type" text DEFAULT 'SPOT' NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "tick_size" numeric(22, 8) DEFAULT '0.00000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "tracking_ready_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "tracked_through_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "tracking_issue" text;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "publication_hash" text;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD COLUMN "admin_analysis" text;--> statement-breakpoint
ALTER TABLE "admin_authenticators" ADD CONSTRAINT "admin_authenticators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_challenges" ADD CONSTRAINT "admin_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_enrollments" ADD CONSTRAINT "admin_enrollments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_actions" ADD CONSTRAINT "setup_actions_setup_id_trade_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."trade_setups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_actions" ADD CONSTRAINT "setup_actions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_analysis_attempts" ADD CONSTRAINT "setup_analysis_attempts_setup_id_trade_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."trade_setups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_analysis_jobs" ADD CONSTRAINT "setup_analysis_jobs_setup_id_trade_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."trade_setups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_authenticators_user_idx" ON "admin_authenticators" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "admin_challenges_expiry_idx" ON "admin_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "admin_challenges_user_idx" ON "admin_challenges" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "setup_actions_setup_idx" ON "setup_actions" USING btree ("setup_id","created_at");--> statement-breakpoint
CREATE INDEX "setup_analysis_attempts_setup_idx" ON "setup_analysis_attempts" USING btree ("setup_id","created_at");--> statement-breakpoint
CREATE INDEX "setup_analysis_due_idx" ON "setup_analysis_jobs" USING btree ("state","next_attempt_at");--> statement-breakpoint
CREATE INDEX "trade_setups_archive_idx" ON "trade_setups" USING btree ("closed_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "trade_setups"."closed_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_single_admin_idx" ON "users" USING btree ("role_code") WHERE "users"."role_code" = 'ADMIN';--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_admin_assurance_pair" CHECK (("sessions"."admin_verified_at" IS NULL) = ("sessions"."admin_activity_at" IS NULL));
--> statement-breakpoint
UPDATE "trade_setups"
SET "tick_size" = CASE
  WHEN "symbol" IN ('BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'AVAXUSDT') THEN 0.01
  WHEN "symbol" IN ('XRPUSDT', 'ADAUSDT') THEN 0.0001
  WHEN "symbol" = 'DOGEUSDT' THEN 0.00001
  ELSE "tick_size"
END;
--> statement-breakpoint
UPDATE "trade_setups"
SET "tracking_ready_at" = "published_at"
WHERE "last_trade_id" IS NOT NULL AND "closed_at" IS NULL;
--> statement-breakpoint
INSERT INTO "setup_analysis_jobs" ("setup_id", "prompt_version")
SELECT "id", 'short-admin-analysis-v1'
FROM "trade_setups"
WHERE "explanation" IS NULL;

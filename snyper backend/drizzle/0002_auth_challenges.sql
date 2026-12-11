CREATE TYPE "public"."otp_purpose" AS ENUM('SIGNUP', 'PASSWORD_RESET');--> statement-breakpoint
CREATE TABLE "otp_challenges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purpose" "otp_purpose" NOT NULL,
	"email" text NOT NULL,
	"user_id" uuid,
	"code_hash" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "otp_challenges_user_binding" CHECK (("otp_challenges"."purpose" = 'PASSWORD_RESET') = ("otp_challenges"."user_id" IS NOT NULL)),
	CONSTRAINT "otp_challenges_attempts_range" CHECK ("otp_challenges"."attempts" BETWEEN 0 AND 5),
	CONSTRAINT "otp_challenges_hash_format" CHECK ("otp_challenges"."code_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "otp_rate_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope_key" text NOT NULL,
	"kind" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signup_grants" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "otp_challenges_current_idx" ON "otp_challenges" USING btree ("purpose","email") WHERE "otp_challenges"."ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX "otp_challenges_expires_idx" ON "otp_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "otp_challenges_ended_idx" ON "otp_challenges" USING btree ("ended_at");--> statement-breakpoint
CREATE INDEX "otp_rate_events_scope_idx" ON "otp_rate_events" USING btree ("scope_key","kind","occurred_at");--> statement-breakpoint
CREATE INDEX "otp_rate_events_cleanup_idx" ON "otp_rate_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "signup_grants_expires_idx" ON "signup_grants" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "signup_grants_consumed_idx" ON "signup_grants" USING btree ("consumed_at");
CREATE TABLE "telegram_link_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"bot_id" bigint NOT NULL,
	"token_digest" text,
	"candidate_chat_id" bigint,
	"candidate_at" timestamp with time zone,
	"code_mac" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "telegram_link_challenges_token_digest_unique" UNIQUE("token_digest"),
	CONSTRAINT "telegram_link_challenges_proof" CHECK (
    "telegram_link_challenges"."attempts" between 0 and 4 and "telegram_link_challenges"."expires_at" > "telegram_link_challenges"."created_at" and (
      ("telegram_link_challenges"."token_digest" is not null and "telegram_link_challenges"."code_mac" is null and "telegram_link_challenges"."candidate_chat_id" is null and "telegram_link_challenges"."candidate_at" is null)
      or ("telegram_link_challenges"."token_digest" is null and "telegram_link_challenges"."code_mac" is not null and "telegram_link_challenges"."candidate_chat_id" is not null and "telegram_link_challenges"."candidate_at" is not null)
    )
  )
);
--> statement-breakpoint
CREATE TABLE "telegram_bot_state" (
	"bot_id" bigint PRIMARY KEY NOT NULL,
	"last_update_id" bigint,
	"last_update_at" timestamp with time zone,
	"next_send_at" timestamp with time zone,
	"cooldown_until" timestamp with time zone,
	"authorization_failed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_chat_pacing" (
	"bot_id" bigint NOT NULL,
	"subject" text NOT NULL,
	"next_send_at" timestamp with time zone NOT NULL,
	CONSTRAINT "telegram_chat_pacing_bot_id_subject_pk" PRIMARY KEY("bot_id","subject")
);
--> statement-breakpoint
CREATE TABLE "telegram_consent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_rate_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_updates" (
	"bot_id" bigint NOT NULL,
	"update_id" bigint NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_updates_bot_id_update_id_pk" PRIMARY KEY("bot_id","update_id")
);
--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" DROP CONSTRAINT "setup_telegram_alerts_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "setup_telegram_links" DROP CONSTRAINT "setup_telegram_links_user_id_users_id_fk";
--> statement-breakpoint
DROP INDEX "setup_telegram_due_idx";--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "generation" uuid;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "bot_id" bigint;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "consent_version" integer;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "lease_id" uuid;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD COLUMN "lease_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "telegram_user_id" bigint;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "bot_id" bigint;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "generation" uuid;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "lifecycle_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "reachable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "consent_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD COLUMN "consent_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "telegram_link_challenges" ADD CONSTRAINT "telegram_link_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_link_challenges" ADD CONSTRAINT "telegram_link_challenges_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_consent_events" ADD CONSTRAINT "telegram_consent_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_link_challenges_owner_idx" ON "telegram_link_challenges" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "telegram_link_challenges_candidate_idx" ON "telegram_link_challenges" USING btree ("bot_id","candidate_chat_id");--> statement-breakpoint
CREATE INDEX "telegram_link_challenges_expiry_idx" ON "telegram_link_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "telegram_link_challenges_session_idx" ON "telegram_link_challenges" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "telegram_chat_pacing_time_idx" ON "telegram_chat_pacing" USING btree ("next_send_at");--> statement-breakpoint
CREATE INDEX "telegram_consent_events_time_idx" ON "telegram_consent_events" USING btree ("at");--> statement-breakpoint
CREATE INDEX "telegram_consent_events_owner_idx" ON "telegram_consent_events" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "telegram_rate_events_subject_idx" ON "telegram_rate_events" USING btree ("subject","at");--> statement-breakpoint
CREATE INDEX "telegram_rate_events_time_idx" ON "telegram_rate_events" USING btree ("at");--> statement-breakpoint
CREATE INDEX "telegram_updates_processed_idx" ON "telegram_updates" USING btree ("processed_at");--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD CONSTRAINT "setup_telegram_alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD CONSTRAINT "setup_telegram_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "setup_telegram_pending_idx" ON "setup_telegram_alerts" USING btree ("bot_id","due_at","setup_id","user_id") WHERE "setup_telegram_alerts"."state" = 'PENDING';--> statement-breakpoint
CREATE INDEX "setup_telegram_expiry_idx" ON "setup_telegram_alerts" USING btree ("expires_at") WHERE "setup_telegram_alerts"."state" = 'PENDING';--> statement-breakpoint
CREATE INDEX "setup_telegram_sending_idx" ON "setup_telegram_alerts" USING btree ("lease_until") WHERE "setup_telegram_alerts"."state" = 'SENDING';--> statement-breakpoint
CREATE INDEX "setup_telegram_alert_user_idx" ON "setup_telegram_alerts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "setup_telegram_alert_retention_idx" ON "setup_telegram_alerts" USING btree ("updated_at") WHERE "setup_telegram_alerts"."state" not in ('PENDING', 'SENDING');--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD CONSTRAINT "setup_telegram_links_telegram_user_id_unique" UNIQUE("telegram_user_id");--> statement-breakpoint
UPDATE "setup_telegram_links" SET "link_hash" = NULL, "link_expires_at" = NULL
WHERE "link_hash" IS NOT NULL OR "link_expires_at" IS NOT NULL;--> statement-breakpoint
UPDATE "setup_telegram_alerts" SET
  "state" = CASE "state" WHEN 'PENDING' THEN 'SUPPRESSED' WHEN 'SENDING' THEN 'UNCERTAIN' ELSE "state" END,
  "recipient_chat_id" = NULL
WHERE "state" IN ('PENDING', 'SENDING') OR "recipient_chat_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD CONSTRAINT "setup_telegram_alert_state" CHECK ("setup_telegram_alerts"."state" in ('PENDING', 'SENDING', 'SENT', 'SUPPRESSED', 'FAILED', 'UNCERTAIN', 'EXPIRED'));--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD CONSTRAINT "setup_telegram_alert_claim" CHECK (
    "setup_telegram_alerts"."attempt_count" between 0 and 1
    and ("setup_telegram_alerts"."state" = 'SENDING') = ("setup_telegram_alerts"."lease_id" is not null and "setup_telegram_alerts"."lease_until" is not null)
    and ("setup_telegram_alerts"."lease_id" is null) = ("setup_telegram_alerts"."lease_until" is null)
    and ("setup_telegram_alerts"."state" <> 'SENDING' or "setup_telegram_alerts"."attempt_count" = 1)
    and ("setup_telegram_alerts"."state" <> 'PENDING' or "setup_telegram_alerts"."attempt_count" = 0)
    and ("setup_telegram_alerts"."state" not in ('PENDING', 'SENDING') or
      ("setup_telegram_alerts"."generation" is not null and "setup_telegram_alerts"."consent_version" is not null and "setup_telegram_alerts"."bot_id" is not null
      and "setup_telegram_alerts"."recipient_chat_id" is not null and "setup_telegram_alerts"."due_at" is not null and "setup_telegram_alerts"."expires_at" is not null))
  );--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD CONSTRAINT "setup_telegram_link_verification" CHECK ((
    ("setup_telegram_links"."generation" is null and "setup_telegram_links"."bot_id" is null and "setup_telegram_links"."telegram_user_id" is null and "setup_telegram_links"."verified_at" is null)
    or ("setup_telegram_links"."generation" is not null and "setup_telegram_links"."bot_id" > 0 and "setup_telegram_links"."bot_id" is not null
      and "setup_telegram_links"."chat_id" > 0 and "setup_telegram_links"."chat_id" is not null and "setup_telegram_links"."telegram_user_id" is not null
      and "setup_telegram_links"."telegram_user_id" = "setup_telegram_links"."chat_id" and "setup_telegram_links"."verified_at" is not null)
  ) and (not "setup_telegram_links"."reachable" or "setup_telegram_links"."generation" is not null)
    and (not "setup_telegram_links"."enabled" or "setup_telegram_links"."reachable") and "setup_telegram_links"."consent_version" >= 0);

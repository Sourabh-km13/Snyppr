CREATE TYPE "public"."copilot_note_status" AS ENUM('disabled', 'pending', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "copilot_onboarding_drafts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"bank_version" integer NOT NULL,
	"consent_version" integer NOT NULL,
	"consented_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answers" jsonb NOT NULL,
	"step" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "copilot_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"bank_version" integer NOT NULL,
	"consent_version" integer NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"answers" jsonb NOT NULL,
	"note_consent" boolean DEFAULT false NOT NULL,
	"note_status" "copilot_note_status" DEFAULT 'disabled' NOT NULL,
	"note_observations" jsonb,
	"note_lease_id" uuid,
	"note_due_at" timestamp with time zone,
	"note_attempts" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "copilot_onboarding_drafts" ADD CONSTRAINT "copilot_onboarding_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_profiles" ADD CONSTRAINT "copilot_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "copilot_onboarding_drafts_updated_idx" ON "copilot_onboarding_drafts" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "copilot_profiles_note_due_idx" ON "copilot_profiles" USING btree ("note_due_at") WHERE "copilot_profiles"."note_status" = 'pending';
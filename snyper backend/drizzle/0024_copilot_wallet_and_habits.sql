CREATE TYPE "public"."copilot_credit_event_kind" AS ENUM('included', 'grant', 'reserve', 'settle', 'release');--> statement-breakpoint
CREATE TYPE "public"."copilot_habit_tag" AS ENUM('followed_plan', 'moved_stop', 'chased_loss', 'unplanned_add', 'skipped_review', 'paused');--> statement-breakpoint
CREATE TYPE "public"."copilot_turn_phase" AS ENUM('waiting', 'reasoning', 'compacting', 'searching', 'using', 'working', 'retrying', 'reviewing');--> statement-breakpoint
CREATE TABLE "copilot_credit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_id" uuid,
	"actor_id" uuid,
	"kind" "copilot_credit_event_kind" NOT NULL,
	"event_key" text NOT NULL,
	"amount" integer NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "copilot_credit_owner_event_key" UNIQUE("user_id","event_key"),
	CONSTRAINT "copilot_credit_amount_valid" CHECK (
    CASE WHEN "copilot_credit_events"."kind" IN ('included', 'grant') THEN "copilot_credit_events"."amount" > 0 AND "copilot_credit_events"."source_id" IS NULL
    ELSE "copilot_credit_events"."amount" = 1 AND "copilot_credit_events"."source_id" IS NOT NULL END)
);
--> statement-breakpoint
CREATE TABLE "copilot_journal" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"habit" "copilot_habit_tag" NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "copilot_journal_user_id_id_pk" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
CREATE TABLE "copilot_learning" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"focus" "copilot_habit_tag",
	"consented_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "copilot_turns" ADD COLUMN "phase" "copilot_turn_phase" DEFAULT 'waiting' NOT NULL;--> statement-breakpoint
ALTER TABLE "copilot_turns" ADD COLUMN "event_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "copilot_credit_events" ADD CONSTRAINT "copilot_credit_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_credit_events" ADD CONSTRAINT "copilot_credit_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_journal" ADD CONSTRAINT "copilot_journal_user_id_copilot_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."copilot_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_learning" ADD CONSTRAINT "copilot_learning_user_id_copilot_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."copilot_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "copilot_credit_owner_created_idx" ON "copilot_credit_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "copilot_journal_owner_date_idx" ON "copilot_journal" USING btree ("user_id","occurred_at");
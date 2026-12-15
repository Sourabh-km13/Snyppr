CREATE TABLE "consultation_emails" (
	"consultation_id" uuid NOT NULL,
	"event" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"attempted_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	CONSTRAINT "consultation_emails_consultation_id_event_pk" PRIMARY KEY("consultation_id","event"),
	CONSTRAINT "consultation_emails_event_valid" CHECK ("consultation_emails"."event" IN ('SCHEDULED', 'REJECTED', 'CANCELLED')),
	CONSTRAINT "consultation_emails_attempts_valid" CHECK ("consultation_emails"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "consultations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"admin_id" uuid,
	"status" text DEFAULT 'REQUESTED' NOT NULL,
	"user_note" text,
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"duration_minutes" integer,
	"meeting_url" text,
	"rejection_reason" text,
	"cancellation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scheduled_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "consultations_status_valid" CHECK ("consultations"."status" IN ('REQUESTED', 'SCHEDULED', 'REJECTED', 'COMPLETED', 'CANCELLED')),
	CONSTRAINT "consultations_operator_valid" CHECK (("consultations"."admin_id" IS NULL) = ("consultations"."status" = 'REQUESTED')),
	CONSTRAINT "consultations_meeting_valid" CHECK (
    CASE WHEN "consultations"."status" IN ('SCHEDULED', 'COMPLETED', 'CANCELLED') THEN
      "consultations"."start_at" IS NOT NULL AND "consultations"."end_at" IS NOT NULL AND "consultations"."duration_minutes" IS NOT NULL
      AND "consultations"."meeting_url" IS NOT NULL AND "consultations"."scheduled_at" IS NOT NULL
      AND "consultations"."duration_minutes" IN (15, 30, 45, 60, 90)
      AND "consultations"."end_at" = "consultations"."start_at" + "consultations"."duration_minutes" * interval '1 minute'
      AND "consultations"."start_at" > "consultations"."scheduled_at"
      AND "consultations"."meeting_url" ~ '^https://meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'
    ELSE "consultations"."start_at" IS NULL AND "consultations"."end_at" IS NULL AND "consultations"."duration_minutes" IS NULL
      AND "consultations"."meeting_url" IS NULL AND "consultations"."scheduled_at" IS NULL END),
	CONSTRAINT "consultations_lifecycle_valid" CHECK (
    ("consultations"."completed_at" IS NOT NULL) = ("consultations"."status" = 'COMPLETED')
    AND ("consultations"."rejected_at" IS NOT NULL) = ("consultations"."status" = 'REJECTED')
    AND ("consultations"."cancelled_at" IS NOT NULL) = ("consultations"."status" = 'CANCELLED')
    AND ("consultations"."rejection_reason" IS NOT NULL) = ("consultations"."status" = 'REJECTED')
    AND ("consultations"."cancellation_reason" IS NOT NULL) = ("consultations"."status" = 'CANCELLED')
    AND ("consultations"."rejection_reason" IS NULL OR length(btrim("consultations"."rejection_reason")) BETWEEN 1 AND 500)
    AND ("consultations"."cancellation_reason" IS NULL OR length(btrim("consultations"."cancellation_reason")) BETWEEN 1 AND 500)
    AND ("consultations"."completed_at" IS NULL OR "consultations"."completed_at" >= "consultations"."end_at")
    AND ("consultations"."cancelled_at" IS NULL OR "consultations"."cancelled_at" >= "consultations"."scheduled_at")
    AND "consultations"."updated_at" >= "consultations"."created_at"
    AND ("consultations"."scheduled_at" IS NULL OR "consultations"."scheduled_at" BETWEEN "consultations"."created_at" AND "consultations"."updated_at")
    AND ("consultations"."completed_at" IS NULL OR "consultations"."completed_at" BETWEEN "consultations"."created_at" AND "consultations"."updated_at")
    AND ("consultations"."rejected_at" IS NULL OR "consultations"."rejected_at" BETWEEN "consultations"."created_at" AND "consultations"."updated_at")
    AND ("consultations"."cancelled_at" IS NULL OR "consultations"."cancelled_at" BETWEEN "consultations"."created_at" AND "consultations"."updated_at"))
);
--> statement-breakpoint
ALTER TABLE "consultation_emails" ADD CONSTRAINT "consultation_emails_consultation_id_consultations_id_fk" FOREIGN KEY ("consultation_id") REFERENCES "public"."consultations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consultations_one_unresolved_user" ON "consultations" USING btree ("user_id") WHERE "consultations"."status" IN ('REQUESTED', 'SCHEDULED');--> statement-breakpoint
CREATE INDEX "consultations_user_created_idx" ON "consultations" USING btree ("user_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "consultations_status_created_idx" ON "consultations" USING btree ("status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "consultations_start_idx" ON "consultations" USING btree ("start_at") WHERE "consultations"."start_at" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE consultations ADD CONSTRAINT consultations_no_overlap
EXCLUDE USING gist (tstzrange(start_at, end_at, '[)') WITH &&)
WHERE (status = 'SCHEDULED');
--> statement-breakpoint
INSERT INTO features (key) VALUES ('ONE_ON_ONE_CONSULTATION') ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO plan_features (plan_code, feature_key, enabled)
SELECT code, 'ONE_ON_ONE_CONSULTATION', code = 'PREMIUM' FROM plans
WHERE code IN ('FREE', 'STANDARD', 'PREMIUM') ON CONFLICT DO NOTHING;

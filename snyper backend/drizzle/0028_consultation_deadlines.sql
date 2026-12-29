ALTER TABLE "consultation_emails" DROP CONSTRAINT "consultation_emails_event_valid";--> statement-breakpoint
ALTER TABLE "consultation_notification_reads" DROP CONSTRAINT "consultation_notification_reads_event_valid";--> statement-breakpoint
ALTER TABLE "consultations" DROP CONSTRAINT "consultations_status_valid";--> statement-breakpoint
ALTER TABLE "consultations" DROP CONSTRAINT "consultations_operator_valid";--> statement-breakpoint
ALTER TABLE "consultations" DROP CONSTRAINT "consultations_meeting_valid";--> statement-breakpoint
ALTER TABLE "consultations" DROP CONSTRAINT "consultations_lifecycle_valid";--> statement-breakpoint
ALTER TABLE "consultations" ADD COLUMN "review_deadline_override_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "consultations" ADD COLUMN "expired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "consultations" ADD COLUMN "did_not_take_place_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "consultations" ADD COLUMN "did_not_take_place_reason" text;--> statement-breakpoint
ALTER TABLE "consultations" ADD COLUMN "unverified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "consultation_emails" ADD CONSTRAINT "consultation_emails_event_valid" CHECK ("consultation_emails"."event" IN ('SCHEDULED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED'));--> statement-breakpoint
ALTER TABLE "consultation_notification_reads" ADD CONSTRAINT "consultation_notification_reads_event_valid" CHECK ("consultation_notification_reads"."event" IN ('SCHEDULED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED'));--> statement-breakpoint
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_status_valid" CHECK ("consultations"."status" IN ('REQUESTED', 'SCHEDULED', 'REJECTED', 'COMPLETED', 'CANCELLED', 'AWAITING_OUTCOME', 'EXPIRED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED'));--> statement-breakpoint
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_operator_valid" CHECK (("consultations"."admin_id" IS NULL) = ("consultations"."status" IN ('REQUESTED', 'EXPIRED')));--> statement-breakpoint
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_meeting_valid" CHECK (
    CASE WHEN "consultations"."status" IN ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'AWAITING_OUTCOME', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED') THEN
      "consultations"."start_at" IS NOT NULL AND "consultations"."end_at" IS NOT NULL AND "consultations"."duration_minutes" IS NOT NULL
      AND "consultations"."meeting_url" IS NOT NULL AND "consultations"."scheduled_at" IS NOT NULL
      AND "consultations"."duration_minutes" IN (15, 30, 45, 60, 90)
      AND "consultations"."end_at" = "consultations"."start_at" + "consultations"."duration_minutes" * interval '1 minute'
      AND "consultations"."start_at" > "consultations"."scheduled_at"
      AND "consultations"."meeting_url" ~ '^https://meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'
    ELSE "consultations"."start_at" IS NULL AND "consultations"."end_at" IS NULL AND "consultations"."duration_minutes" IS NULL
      AND "consultations"."meeting_url" IS NULL AND "consultations"."scheduled_at" IS NULL END);--> statement-breakpoint
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_lifecycle_valid" CHECK (
    ("consultations"."expired_at" IS NOT NULL) = ("consultations"."status" = 'EXPIRED')
    AND ("consultations"."did_not_take_place_at" IS NOT NULL) = ("consultations"."status" = 'DID_NOT_TAKE_PLACE')
    AND ("consultations"."did_not_take_place_reason" IS NOT NULL) = ("consultations"."status" = 'DID_NOT_TAKE_PLACE')
    AND ("consultations"."unverified_at" IS NOT NULL) = ("consultations"."status" = 'UNVERIFIED')
    AND ("consultations"."did_not_take_place_reason" IS NULL OR length(btrim("consultations"."did_not_take_place_reason")) BETWEEN 1 AND 500)
    AND ("consultations"."expired_at" IS NULL OR "consultations"."expired_at" BETWEEN "consultations"."created_at" + interval '48 hours' AND "consultations"."updated_at")
    AND ("consultations"."did_not_take_place_at" IS NULL OR "consultations"."did_not_take_place_at" BETWEEN "consultations"."end_at" AND "consultations"."updated_at")
    AND ("consultations"."unverified_at" IS NULL OR "consultations"."unverified_at" BETWEEN
      coalesce("consultations"."review_deadline_override_at", "consultations"."end_at" + interval '72 hours') AND "consultations"."updated_at")
    AND ("consultations"."completed_at" IS NOT NULL) = ("consultations"."status" = 'COMPLETED')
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
    AND ("consultations"."cancelled_at" IS NULL OR "consultations"."cancelled_at" BETWEEN "consultations"."created_at" AND "consultations"."updated_at"));
--> statement-breakpoint
-- Give meetings that ended before rollout a full outcome review window.
UPDATE consultations
SET status = 'AWAITING_OUTCOME',
    review_deadline_override_at = statement_timestamp() + interval '72 hours',
    updated_at = statement_timestamp()
WHERE status = 'SCHEDULED' AND end_at <= statement_timestamp();

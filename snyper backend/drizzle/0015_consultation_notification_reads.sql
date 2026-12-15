CREATE TABLE "consultation_notification_reads" (
	"consultation_id" uuid NOT NULL,
	"event" text NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consultation_notification_reads_consultation_id_event_pk" PRIMARY KEY("consultation_id","event"),
	CONSTRAINT "consultation_notification_reads_event_valid" CHECK ("consultation_notification_reads"."event" IN ('SCHEDULED', 'REJECTED', 'CANCELLED'))
);
--> statement-breakpoint
ALTER TABLE "consultation_notification_reads" ADD CONSTRAINT "consultation_notification_reads_consultation_id_consultations_id_fk" FOREIGN KEY ("consultation_id") REFERENCES "public"."consultations"("id") ON DELETE no action ON UPDATE no action;
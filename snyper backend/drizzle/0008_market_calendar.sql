CREATE TABLE "calendar_sync_state" (
	"stream" varchar(40) PRIMARY KEY NOT NULL,
	"last_attempt" timestamp with time zone,
	"last_success" timestamp with time zone,
	"coverage" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"next_due_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"failure" varchar(40),
	"failures" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "economic_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" varchar(24) NOT NULL,
	"occurrence_key" varchar(256) NOT NULL,
	"sequence" integer,
	"series_key" varchar(40) NOT NULL,
	"reference_period" varchar(32),
	"source_date" date NOT NULL,
	"scheduled_at" timestamp with time zone,
	"status" varchar(16) NOT NULL,
	"observations" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "economic_event_occurrence" UNIQUE("source","occurrence_key"),
	CONSTRAINT "economic_event_version" CHECK ("economic_events"."revision" > 0 AND "economic_events"."sequence" >= 0),
	CONSTRAINT "economic_event_status" CHECK ("economic_events"."status" IN ('scheduled','provisional','cancelled','postponed','unknown')),
	CONSTRAINT "economic_event_observations" CHECK (jsonb_typeof("economic_events"."observations") = 'object')
);
--> statement-breakpoint
CREATE INDEX "economic_events_timed" ON "economic_events" USING btree ("scheduled_at","id");--> statement-breakpoint
CREATE INDEX "economic_events_dates" ON "economic_events" USING btree ("source_date","id");
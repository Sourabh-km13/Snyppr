CREATE TABLE "market_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurrence_key" varchar(256) NOT NULL,
	"title" varchar(160) NOT NULL,
	"currency" varchar(3) NOT NULL,
	"impact" varchar(8) NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"forecast" varchar(40),
	"previous" varchar(40),
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "market_events_occurrence_key_unique" UNIQUE("occurrence_key"),
	CONSTRAINT "market_event_impact" CHECK ("market_events"."impact" IN ('low','medium','high','holiday'))
);
--> statement-breakpoint
CREATE INDEX "market_events_timed" ON "market_events" USING btree ("scheduled_at","id");
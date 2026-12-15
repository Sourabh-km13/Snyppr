CREATE TABLE "news_feed_state" (
	"feed" varchar(32) PRIMARY KEY NOT NULL,
	"last_attempt" timestamp with time zone,
	"last_success" timestamp with time zone,
	"next_due_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"etag" varchar(256),
	"last_modified" varchar(64),
	"failure" varchar(40),
	"failures" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "news_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feed" varchar(32) NOT NULL,
	"source" varchar(16) NOT NULL,
	"guid" varchar(512) NOT NULL,
	"url" varchar(1024) NOT NULL,
	"title" varchar(500) NOT NULL,
	"category" varchar(16) NOT NULL,
	"currency" varchar(3) NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "news_item_identity" UNIQUE("source","guid"),
	CONSTRAINT "news_items_category_check" CHECK ("news_items"."category" in ('policy', 'speech', 'press'))
);
--> statement-breakpoint
CREATE INDEX "news_items_published" ON "news_items" USING btree ("published_at","id");
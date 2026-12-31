CREATE TYPE "public"."credit_event_kind" AS ENUM('included', 'grant', 'reserve', 'settle', 'release', 'debit', 'refund');--> statement-breakpoint
CREATE TABLE "credit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_id" uuid,
	"actor_id" uuid,
	"kind" "credit_event_kind" NOT NULL,
	"event_key" text NOT NULL,
	"amount" integer NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_owner_event_key" UNIQUE("user_id","event_key"),
	CONSTRAINT "credit_amount_valid" CHECK (
    CASE
      WHEN "credit_events"."kind" IN ('included', 'grant') THEN "credit_events"."amount" > 0 AND "credit_events"."source_id" IS NULL
      WHEN "credit_events"."kind" IN ('debit', 'refund') THEN "credit_events"."amount" > 0 AND "credit_events"."source_id" IS NOT NULL
      ELSE "credit_events"."amount" = 1 AND "credit_events"."source_id" IS NOT NULL
    END)
);
--> statement-breakpoint
ALTER TABLE "setup_checks" DROP CONSTRAINT "setup_checks_valid_charge";--> statement-breakpoint
ALTER TABLE "credit_events" ADD CONSTRAINT "credit_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_events" ADD CONSTRAINT "credit_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_owner_created_idx" ON "credit_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "credit_owner_source_idx" ON "credit_events" USING btree ("user_id","source_id");--> statement-breakpoint
ALTER TABLE "setup_checks" ADD CONSTRAINT "setup_checks_valid_charge" CHECK ("setup_checks"."debit" IN (0,3) AND "setup_checks"."balance" >= 0);--> statement-breakpoint
INSERT INTO "credit_events" ("id", "user_id", "source_id", "actor_id", "kind", "event_key", "amount", "expires_at", "created_at")
SELECT "id", "user_id", "source_id", "actor_id", "kind"::text::"credit_event_kind", "event_key", "amount", "expires_at", "created_at"
FROM "copilot_credit_events"
ON CONFLICT ("user_id", "event_key") DO NOTHING;--> statement-breakpoint
WITH legacy_free_spend AS (
  SELECT u.id AS user_id, u.created_at + interval '7 days' AS expires_at, LEAST(20, sum(sc.debit))::int AS spent
  FROM "users" u
  JOIN "setup_checks" sc ON sc.user_id = u.id
  WHERE sc.debit > 0
    AND u.created_at + interval '7 days' > statement_timestamp()
    AND NOT EXISTS (
      SELECT 1 FROM "credit_events" ce
      WHERE ce.user_id = u.id AND ce.event_key = 'free_trial'
    )
  GROUP BY u.id, u.created_at
), inserted_lots AS (
  INSERT INTO "credit_events" ("user_id", "kind", "event_key", "amount", "expires_at")
  SELECT user_id, 'included'::"credit_event_kind", 'free_trial', 20, expires_at
  FROM legacy_free_spend
  ON CONFLICT ("user_id", "event_key") DO NOTHING
  RETURNING id, user_id
)
INSERT INTO "credit_events" ("user_id", "source_id", "kind", "event_key", "amount")
SELECT l.user_id, l.id, 'debit'::"credit_event_kind", 'setup_migration:legacy', s.spent
FROM inserted_lots l
JOIN legacy_free_spend s ON s.user_id = l.user_id
WHERE s.spent > 0
ON CONFLICT ("user_id", "event_key") DO NOTHING;
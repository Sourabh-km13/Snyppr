CREATE TABLE "setup_checks" (
	"user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"symbol" text NOT NULL,
	"setup_id" uuid,
	"debit" integer NOT NULL,
	"balance" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "setup_checks_user_id_request_id_pk" PRIMARY KEY("user_id","request_id"),
	CONSTRAINT "setup_checks_valid_charge" CHECK ("setup_checks"."debit" IN (0,3) AND "setup_checks"."balance" BETWEEN 0 AND 20)
);
--> statement-breakpoint
CREATE TABLE "setup_unlocks" (
	"user_id" uuid NOT NULL,
	"setup_id" uuid NOT NULL,
	CONSTRAINT "setup_unlocks_user_id_setup_id_pk" PRIMARY KEY("user_id","setup_id")
);
--> statement-breakpoint
CREATE TABLE "trade_setups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"publisher_id" uuid NOT NULL,
	"symbol" text NOT NULL,
	"direction" text NOT NULL,
	"entry_low" numeric(22, 8) NOT NULL,
	"entry_high" numeric(22, 8) NOT NULL,
	"target_one" numeric(22, 8) NOT NULL,
	"target_two" numeric(22, 8) NOT NULL,
	"stop" numeric(22, 8) NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"state" text DEFAULT 'WAITING' NOT NULL,
	"last_trade_id" bigint,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explanation" jsonb,
	"analysis_attempts" bigint DEFAULT 0 NOT NULL,
	"next_analysis_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trade_setups_valid_direction" CHECK ("trade_setups"."direction" IN ('LONG', 'SHORT')),
	CONSTRAINT "trade_setups_valid_state" CHECK ("trade_setups"."state" IN ('WAITING', 'ACTIVE', 'TP2', 'STOP', 'TP1_STOP', 'EXPIRED', 'CANCELLED', 'MANUALLY_CLOSED'))
);
--> statement-breakpoint
ALTER TABLE "setup_checks" ADD CONSTRAINT "setup_checks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_checks" ADD CONSTRAINT "setup_checks_setup_id_trade_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."trade_setups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_unlocks" ADD CONSTRAINT "setup_unlocks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_unlocks" ADD CONSTRAINT "setup_unlocks_setup_id_trade_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."trade_setups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_setups" ADD CONSTRAINT "trade_setups_publisher_id_users_id_fk" FOREIGN KEY ("publisher_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trade_setups_one_open_symbol" ON "trade_setups" USING btree ("symbol") WHERE "trade_setups"."state" IN ('WAITING', 'ACTIVE');
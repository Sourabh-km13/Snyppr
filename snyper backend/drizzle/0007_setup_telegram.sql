CREATE TABLE "setup_telegram_alerts" (
	"setup_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"state" text DEFAULT 'PENDING' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "setup_telegram_alerts_setup_id_user_id_pk" PRIMARY KEY("setup_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "setup_telegram_links" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"chat_id" bigint,
	"link_hash" text,
	"link_expires_at" timestamp with time zone,
	CONSTRAINT "setup_telegram_links_chat_id_unique" UNIQUE("chat_id"),
	CONSTRAINT "setup_telegram_links_link_hash_unique" UNIQUE("link_hash")
);
--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD CONSTRAINT "setup_telegram_alerts_setup_id_trade_setups_id_fk" FOREIGN KEY ("setup_id") REFERENCES "public"."trade_setups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_telegram_alerts" ADD CONSTRAINT "setup_telegram_alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_telegram_links" ADD CONSTRAINT "setup_telegram_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
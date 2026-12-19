CREATE TYPE "public"."copilot_message_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TYPE "public"."copilot_turn_state" AS ENUM('queued', 'working', 'replied', 'care', 'redirected', 'failed', 'stopped');--> statement-breakpoint
CREATE TABLE "copilot_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"role" "copilot_message_role" NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "copilot_messages_chat_sequence_unique" UNIQUE("chat_id","sequence"),
	CONSTRAINT "copilot_messages_chat_id_unique" UNIQUE("chat_id","id")
);
--> statement-breakpoint
CREATE TABLE "copilot_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"job_id" uuid,
	"request_key" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"reply_id" uuid,
	"state" "copilot_turn_state" DEFAULT 'queued' NOT NULL,
	"reason" text,
	"model" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "copilot_turns_job_id_unique" UNIQUE("job_id"),
	CONSTRAINT "copilot_turns_request_unique" UNIQUE("user_id","request_key")
);
--> statement-breakpoint
ALTER TABLE "copilot_chats" ADD COLUMN "title" text DEFAULT 'New conversation' NOT NULL;--> statement-breakpoint
ALTER TABLE "copilot_chats" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "copilot_chats" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "copilot_chats" ADD COLUMN "summarized_through" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "copilot_chats" ADD COLUMN "carried_context" text;--> statement-breakpoint
ALTER TABLE "copilot_messages" ADD CONSTRAINT "copilot_messages_chat_owner_fk" FOREIGN KEY ("user_id","chat_id") REFERENCES "public"."copilot_chats"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_turns" ADD CONSTRAINT "copilot_turns_job_id_copilot_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."copilot_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_turns" ADD CONSTRAINT "copilot_turns_chat_owner_fk" FOREIGN KEY ("user_id","chat_id") REFERENCES "public"."copilot_chats"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_turns" ADD CONSTRAINT "copilot_turns_message_fk" FOREIGN KEY ("chat_id","message_id") REFERENCES "public"."copilot_messages"("chat_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot_turns" ADD CONSTRAINT "copilot_turns_reply_fk" FOREIGN KEY ("chat_id","reply_id") REFERENCES "public"."copilot_messages"("chat_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "copilot_turns_active_chat_idx" ON "copilot_turns" USING btree ("chat_id") WHERE "copilot_turns"."state" IN ('queued', 'working');--> statement-breakpoint
CREATE INDEX "copilot_turns_owner_created_idx" ON "copilot_turns" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "copilot_chats_owner_updated_idx" ON "copilot_chats" USING btree ("user_id","updated_at","id");
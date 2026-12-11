CREATE TYPE "public"."account_status" AS ENUM('ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "plans" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"plan_code" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"scheduled_ends_at" timestamp with time zone,
	"termination_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_valid_range" CHECK ("subscriptions"."ends_at" IS NULL OR "subscriptions"."ends_at" >= "subscriptions"."starts_at"),
	CONSTRAINT "subscriptions_plan_validity" CHECK (
    ("subscriptions"."plan_code" = 'FREE' AND "subscriptions"."scheduled_ends_at" IS NULL)
    OR (
      "subscriptions"."plan_code" <> 'FREE'
      AND "subscriptions"."ends_at" IS NOT NULL
      AND "subscriptions"."scheduled_ends_at" IS NOT NULL
      AND "subscriptions"."scheduled_ends_at" > "subscriptions"."starts_at"
      AND "subscriptions"."ends_at" <= "subscriptions"."scheduled_ends_at"
      AND ("subscriptions"."ends_at" = "subscriptions"."scheduled_ends_at" OR coalesce(btrim("subscriptions"."termination_reason"), '') <> '')
    )
  )
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"password_hash" text NOT NULL,
	"role_code" text DEFAULT 'USER' NOT NULL,
	"email_verified_at" timestamp with time zone NOT NULL,
	"status" "account_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_email_canonical" CHECK ("users"."email" <> '' AND "users"."email" = lower(btrim("users"."email"))),
	CONSTRAINT "users_full_name_present" CHECK (btrim("users"."full_name") <> ''),
	CONSTRAINT "users_indian_phone" CHECK ("users"."phone" ~ '^[+]91[0-9]{10}$')
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_code_plans_code_fk" FOREIGN KEY ("plan_code") REFERENCES "public"."plans"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_code_roles_code_fk" FOREIGN KEY ("role_code") REFERENCES "public"."roles"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subscriptions_user_start_idx" ON "subscriptions" USING btree ("user_id","starts_at");
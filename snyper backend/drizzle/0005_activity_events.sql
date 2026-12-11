CREATE TYPE "public"."activity_kind" AS ENUM('ACCOUNT_CREATED', 'PASSWORD_RESET', 'ADMIN_ROLE_CHANGED', 'PAID_PLAN_ASSIGNED', 'PAID_PLAN_REVOKED');--> statement-breakpoint
CREATE TABLE "activity_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "activity_kind" NOT NULL,
	"actor_user_id" uuid,
	"database_actor" text,
	"subject_user_id" uuid,
	"subscription_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_subject_user_id_users_id_fk" FOREIGN KEY ("subject_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_events_occurred_idx" ON "activity_events" USING btree ("occurred_at","id");
--> statement-breakpoint
INSERT INTO public.activity_events (kind, subject_user_id, occurred_at)
SELECT 'ACCOUNT_CREATED', id, created_at FROM public.users
WHERE created_at > statement_timestamp() - interval '90 days';
--> statement-breakpoint
INSERT INTO public.activity_events (kind, subject_user_id, subscription_id, occurred_at, details)
SELECT 'PAID_PLAN_ASSIGNED', user_id, id, created_at, jsonb_build_object('plan', plan_code)
FROM public.subscriptions
WHERE plan_code <> 'FREE' AND created_at > statement_timestamp() - interval '90 days';
--> statement-breakpoint
CREATE FUNCTION public.record_account_activity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.activity_events (kind, subject_user_id, database_actor, details)
    VALUES ('ACCOUNT_CREATED', NEW.id, session_user, jsonb_build_object('role', NEW.role_code));
  ELSIF OLD.role_code IS DISTINCT FROM NEW.role_code AND (OLD.role_code = 'ADMIN' OR NEW.role_code = 'ADMIN') THEN
    INSERT INTO public.activity_events (kind, subject_user_id, database_actor, details)
    VALUES ('ADMIN_ROLE_CHANGED', NEW.id, session_user, jsonb_build_object('previousRole', OLD.role_code, 'role', NEW.role_code));
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER account_activity_after_write AFTER INSERT OR UPDATE OF role_code ON public.users
FOR EACH ROW EXECUTE FUNCTION public.record_account_activity();
--> statement-breakpoint
CREATE FUNCTION public.record_paid_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.activity_events (kind, subject_user_id, subscription_id, database_actor, details)
  VALUES ('PAID_PLAN_ASSIGNED', NEW.user_id, NEW.id, session_user, jsonb_build_object('plan', NEW.plan_code));
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER paid_assignment_after_insert AFTER INSERT ON public.subscriptions
FOR EACH ROW WHEN (NEW.plan_code <> 'FREE') EXECUTE FUNCTION public.record_paid_assignment();

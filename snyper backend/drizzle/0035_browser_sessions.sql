ALTER TYPE "public"."activity_kind" ADD VALUE 'ADMIN_SESSION_REVOKED';--> statement-breakpoint
ALTER TYPE "public"."activity_kind" ADD VALUE 'ADMIN_OTHER_SESSIONS_REVOKED';--> statement-breakpoint
DROP INDEX "sessions_active_by_user_idx";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "browser" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "os" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "region" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "revocation_reason" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "previous_refresh_hash" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "refresh_attempt_hash" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "refresh_retry_until" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_previous_refresh_hash_idx" ON "sessions" USING btree ("previous_refresh_hash") WHERE "sessions"."previous_refresh_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sessions_active_by_user_idx" ON "sessions" USING btree ("user_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "sessions"."revoked_at" IS NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_refresh_recovery_fields" CHECK (num_nonnulls("sessions"."previous_refresh_hash", "sessions"."refresh_attempt_hash", "sessions"."refresh_retry_until") IN (0, 3));--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_revocation_reason_valid" CHECK ("sessions"."revocation_reason" IS NULL OR ("sessions"."revocation_reason" IN ('SESSION_LIMIT', 'PLAN_DOWNGRADE', 'BROWSER_REPLACED', 'SIGN_OUT', 'ADMIN_REVOKED', 'PASSWORD_RESET', 'ACCOUNT_DISABLED', 'ROLE_CHANGED') AND "sessions"."revoked_at" IS NOT NULL));
--> statement-breakpoint
CREATE FUNCTION public.revoke_sessions_on_account_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.sessions
  SET revoked_at = statement_timestamp(),
      revocation_reason = CASE WHEN NEW.status = 'SUSPENDED' THEN 'ACCOUNT_DISABLED' ELSE 'ROLE_CHANGED' END,
      previous_refresh_hash = NULL,
      refresh_attempt_hash = NULL,
      refresh_retry_until = NULL
  WHERE user_id = NEW.id AND revoked_at IS NULL;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER revoke_sessions_after_account_change
AFTER UPDATE OF status, role_code ON public.users
FOR EACH ROW
WHEN ((OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'SUSPENDED') OR OLD.role_code IS DISTINCT FROM NEW.role_code)
EXECUTE FUNCTION public.revoke_sessions_on_account_change();
--> statement-breakpoint
UPDATE public.sessions AS s
SET revoked_at = statement_timestamp(), revocation_reason = 'ACCOUNT_DISABLED'
FROM public.users AS u
WHERE s.user_id = u.id AND s.revoked_at IS NULL AND u.status = 'SUSPENDED';

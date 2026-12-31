INSERT INTO "features" ("key") VALUES ('telegram_setup_alerts') ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "plan_features" ("plan_code", "feature_key", "enabled")
SELECT "code", 'telegram_setup_alerts', "code" = 'PREMIUM' FROM "plans"
WHERE "code" IN ('FREE', 'STANDARD', 'PREMIUM')
ON CONFLICT DO NOTHING;

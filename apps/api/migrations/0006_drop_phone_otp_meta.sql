DELETE FROM "platform_secrets" WHERE "key_name" IN ('META_WABA_TOKEN', 'META_APP_SECRET');--> statement-breakpoint
ALTER TABLE "meta_alerts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "otp_usage_monthly" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "otp_verifications" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "meta_alerts" CASCADE;--> statement-breakpoint
DROP TABLE "otp_usage_monthly" CASCADE;--> statement-breakpoint
DROP TABLE "otp_verifications" CASCADE;--> statement-breakpoint
ALTER TABLE "players" DROP CONSTRAINT "players_phone_hmac_unique";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP CONSTRAINT "platform_pricing_positive";--> statement-breakpoint
ALTER TABLE "platform_secrets" DROP CONSTRAINT "platform_secrets_key_name";--> statement-breakpoint
DROP INDEX "campaign_recipients_message";--> statement-breakpoint
UPDATE "players" SET "google_sub_hmac" = 'legacy:' || "id"::text WHERE "google_sub_hmac" IS NULL;--> statement-breakpoint
ALTER TABLE "players" ALTER COLUMN "google_sub_hmac" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_recipients" DROP COLUMN "meta_message_id";--> statement-breakpoint
ALTER TABLE "platform_config" DROP COLUMN "otp_daily_limit_global";--> statement-breakpoint
ALTER TABLE "platform_config" DROP COLUMN "otp_daily_limit_per_tenant";--> statement-breakpoint
ALTER TABLE "platform_config" DROP COLUMN "otp_override_until";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP COLUMN "base_otp_quota";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP COLUMN "pro_otp_quota";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP COLUMN "otp_overage_paise";--> statement-breakpoint
ALTER TABLE "players" DROP COLUMN "phone_hmac";--> statement-breakpoint
ALTER TABLE "players" DROP COLUMN "phone_encrypted_aes256";--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_google_sub_hmac_unique" UNIQUE("google_sub_hmac");--> statement-breakpoint
ALTER TABLE "platform_pricing" ADD CONSTRAINT "platform_pricing_positive" CHECK ("platform_pricing"."base_plan_paise" > 0 and "platform_pricing"."pro_plan_paise" > 0 and "platform_pricing"."whatsapp_marketing_paise" > 0);--> statement-breakpoint
ALTER TABLE "platform_secrets" ADD CONSTRAINT "platform_secrets_key_name" CHECK (key_name in ('SARVAM_API_KEY', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'));
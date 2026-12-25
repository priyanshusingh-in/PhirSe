-- Phase 2, step 2 of 2: remove the wallet, the tiers, per-message prices and the status DELIVERED.
-- A paid top-up holds money with no plan or wallet to show for it, so the migration stops before anything is dropped.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payment_orders" WHERE "kind" = 'TOPUP' AND "status" = 'PAID') THEN
    RAISE EXCEPTION 'Paid wallet top-up orders exist; refund or reconcile them before migration 0009 can run';
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "wallet_ledger" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "wallet_ledger" CASCADE;--> statement-breakpoint
ALTER TABLE "campaign_recipients" DROP CONSTRAINT "campaign_recipients_status";--> statement-breakpoint
ALTER TABLE "campaigns" DROP CONSTRAINT "campaigns_amounts";--> statement-breakpoint
-- Only unpaid top-up orders can be left at this point, so these rows are removed before their kind column goes.
DELETE FROM "payment_orders" WHERE "kind" = 'TOPUP';--> statement-breakpoint
ALTER TABLE "payment_orders" DROP CONSTRAINT "payment_orders_kind";--> statement-breakpoint
ALTER TABLE "payment_orders" DROP CONSTRAINT "payment_orders_plan_tier";--> statement-breakpoint
ALTER TABLE "payment_orders" DROP CONSTRAINT "payment_orders_amount";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP CONSTRAINT "platform_pricing_positive";--> statement-breakpoint
ALTER TABLE "tenants" DROP CONSTRAINT "tenants_plan_tier";--> statement-breakpoint
ALTER TABLE "tenants" DROP CONSTRAINT "tenants_wallet_not_negative";--> statement-breakpoint
ALTER TABLE "campaigns" DROP COLUMN "unit_price_paise";--> statement-breakpoint
ALTER TABLE "campaigns" DROP COLUMN "total_cost_paise";--> statement-breakpoint
ALTER TABLE "payment_orders" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "payment_orders" DROP COLUMN "plan_tier";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP COLUMN "base_plan_paise";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP COLUMN "pro_plan_paise";--> statement-breakpoint
ALTER TABLE "platform_pricing" DROP COLUMN "whatsapp_marketing_paise";--> statement-breakpoint
ALTER TABLE "tenants" DROP COLUMN "plan_tier";--> statement-breakpoint
ALTER TABLE "tenants" DROP COLUMN "wallet_balance_paise";--> statement-breakpoint
-- DELIVERED is gone: a sent message is SENT (delivery reports are not used any more).
UPDATE "campaign_recipients" SET "status" = 'SENT' WHERE "status" = 'DELIVERED';--> statement-breakpoint
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_status" CHECK (status in ('QUEUED', 'SENT', 'FAILED', 'SKIPPED_COOLDOWN'));--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_amounts" CHECK ("campaigns"."recipient_count" >= 0);--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_amount" CHECK ("payment_orders"."amount_paise" >= 0);
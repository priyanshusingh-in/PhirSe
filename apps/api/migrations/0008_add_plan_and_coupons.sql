-- Phase 2, step 1 of 2: add the new columns and tables. The single plan price is copied from base_plan_paise;
-- the old price, tier, wallet and ledger columns and tables are removed in 0009.
CREATE TABLE "coupon_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"payment_order_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupon_redemptions_payment_order_id_unique" UNIQUE("payment_order_id"),
	CONSTRAINT "coupon_redemptions_coupon_tenant" UNIQUE("coupon_id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"percent_off" integer NOT NULL,
	"starts_on" date,
	"expires_on" date NOT NULL,
	"max_uses" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_admin_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_unique" UNIQUE("code"),
	CONSTRAINT "coupons_code_upper" CHECK ("coupons"."code" = upper("coupons"."code")),
	CONSTRAINT "coupons_code_length" CHECK (length("coupons"."code") between 3 and 40),
	CONSTRAINT "coupons_percent_off" CHECK ("coupons"."percent_off" between 1 and 100),
	CONSTRAINT "coupons_dates" CHECK ("coupons"."starts_on" is null or "coupons"."starts_on" <= "coupons"."expires_on"),
	CONSTRAINT "coupons_max_uses" CHECK ("coupons"."max_uses" >= 1)
);
--> statement-breakpoint
ALTER TABLE "campaign_recipients" ADD COLUMN "provider_message_id" text;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD COLUMN "coupon_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD COLUMN "discount_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_pricing" ADD COLUMN "plan_paise" integer;--> statement-breakpoint
UPDATE "platform_pricing" SET "plan_paise" = "base_plan_paise";--> statement-breakpoint
ALTER TABLE "platform_pricing" ALTER COLUMN "plan_paise" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_payment_order_id_payment_orders_id_fk" FOREIGN KEY ("payment_order_id") REFERENCES "public"."payment_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_created_by_admin_id_admins_id_fk" FOREIGN KEY ("created_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_recipients_provider_message" ON "campaign_recipients" USING btree ("provider_message_id");--> statement-breakpoint
ALTER TABLE "platform_pricing" ADD CONSTRAINT "platform_pricing_plan_paise" CHECK ("platform_pricing"."plan_paise" >= 0);
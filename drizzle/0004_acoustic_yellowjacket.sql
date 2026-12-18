ALTER TABLE "sale_items" ADD COLUMN "list_price" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "discount_amount" numeric(18, 4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "discount_label" text;
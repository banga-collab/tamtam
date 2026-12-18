ALTER TABLE "sales" ADD COLUMN "payment_method" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "order_type" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "table_label" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "cash_received" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "ticket_number" integer;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
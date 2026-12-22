ALTER TABLE "organizations" ALTER COLUMN "product_name" SET DEFAULT 'Tamtam OS';--> statement-breakpoint
UPDATE "organizations" SET "product_name" = 'Tamtam OS' WHERE "product_name" = 'RestaurantOS';

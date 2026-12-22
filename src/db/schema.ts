/**
 * RestaurantOS — database schema (PostgreSQL).
 *
 * Principles
 * - UUID primary keys, created_at / updated_at everywhere.
 * - Every business row is scoped by organization (and restaurant where relevant).
 * - Quantities and money are NUMERIC (never float).
 * - stock_movements is the source of truth; stock_balances is a projection
 *   maintained in the same DB transaction as each movement.
 * - Movements are never updated or deleted: corrections are compensating rows.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};
const qty = (name: string) => numeric(name, { precision: 18, scale: 4 });
const money = (name: string) => numeric(name, { precision: 18, scale: 4 });

/* ───────────────────────── Enums ───────────────────────── */

export const trackingMethod = pgEnum("tracking_method", [
  "DIRECT_UNIT",
  "RECIPE_INGREDIENT",
  "CONSUMABLE",
  "REUSABLE_ASSET",
  "MANUAL_ONLY",
]);

export const movementType = pgEnum("movement_type", [
  "OPENING_BALANCE",
  "PURCHASE_RECEIPT",
  "SALES_CONSUMPTION",
  "MANUAL_CONSUMPTION",
  "WASTE",
  "BREAKAGE",
  "STOCK_TRANSFER",
  "INVENTORY_ADJUSTMENT",
  "CUSTOMER_RETURN",
  "PRODUCTION_CONSUMPTION",
  "REVERSAL",
  "PRODUCTION_OUTPUT",
]);

export type MovementTypeValue = (typeof movementType.enumValues)[number];

export const unitDimension =pgEnum("unit_dimension", ["MASS", "VOLUME", "COUNT"]);

export const poStatus = pgEnum("po_status", [
  "DRAFT",
  "SUBMITTED",
  "PARTIALLY_RECEIVED",
  "RECEIVED",
  "CANCELLED",
]);

export const receiptStatus = pgEnum("receipt_status", ["DRAFT", "VALIDATED", "CANCELLED"]);

export const saleStatus = pgEnum("sale_status", [
  "OPEN",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);

export const wasteReason = pgEnum("waste_reason", [
  "EXPIRED",
  "PREPARATION",
  "SPOILED",
  "OVERPRODUCTION",
  "BROKEN",
  "LOST",
  "OTHER",
]);

export const countStatus = pgEnum("count_status", [
  "IN_PROGRESS",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
]);

export const alertSeverity = pgEnum("alert_severity", ["INFO", "WARNING", "CRITICAL"]);

/* ───────────────────────── Tenancy & people ───────────────────────── */

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  productName: text("product_name").notNull().default("RestaurantOS"),
  currency: text("currency").notNull().default("MAD"),
  locale: text("locale").notNull().default("fr-MA"),
  isDemo: boolean("is_demo").notNull().default(false),
  /** Editable settings: payroll rates, etc. See src/domain/payroll.ts for defaults. */
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  ...timestamps,
});

export const restaurants = pgTable(
  "restaurants",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    timezone: text("timezone").notNull().default("Africa/Casablanca"),
    ...timestamps,
  },
  (t) => [index("restaurants_org_idx").on(t.organizationId)],
);

export const locations = pgTable(
  "locations",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("STORAGE"), // STORAGE | COLD_ROOM | FREEZER | BAR | KITCHEN
    /** false = removed from the lists. Its history stays. */
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("locations_restaurant_idx").on(t.restaurantId)],
);

export const roles = pgTable(
  "roles",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    key: text("key").notNull(), // OWNER | ADMIN | MANAGER | STOCK_MANAGER | CASHIER | KITCHEN | ACCOUNTANT
    name: text("name").notNull(),
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    ...timestamps,
  },
  (t) => [uniqueIndex("roles_org_key_uq").on(t.organizationId, t.key)],
);

export const users = pgTable(
  "users",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    roleId: uuid("role_id").notNull().references(() => roles.id),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

/** Signed-in sessions. Only a hash of the cookie token is stored. */
export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────────────────── Catalogue ───────────────────────── */

export const categories = pgTable(
  "categories",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("categories_org_key_uq").on(t.organizationId, t.key)],
);

/**
 * Units. Each unit belongs to a dimension and has a factor to the dimension's
 * base unit (g for MASS, ml for VOLUME, piece for COUNT).
 * Packaging units (carton, box…) are product-specific and live on products as
 * purchase_unit + conversion_factor.
 */
export const units = pgTable(
  "units",
  {
    id: id(),
    organizationId: uuid("organization_id").references(() => organizations.id), // null = system unit
    code: text("code").notNull(),
    name: text("name").notNull(),
    dimension: unitDimension("dimension").notNull(),
    factorToBase: numeric("factor_to_base", { precision: 18, scale: 6 }).notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("units_org_code_uq").on(t.organizationId, t.code)],
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    taxId: text("tax_id"),
    paymentTerms: text("payment_terms"),
    leadTimeDays: integer("lead_time_days").notNull().default(2),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [index("suppliers_org_idx").on(t.organizationId)],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    categoryId: uuid("category_id").notNull().references(() => categories.id),
    name: text("name").notNull(),
    sku: text("sku").notNull(),
    barcode: text("barcode"),
    description: text("description"),
    imageUrl: text("image_url"),
    /** Unit stock is counted in (g, ml, piece…). */
    stockUnitId: uuid("stock_unit_id").notNull().references(() => units.id),
    /** Label of the supplier packaging, e.g. "Carton 12 × 1 L". */
    purchaseUnitLabel: text("purchase_unit_label").notNull(),
    /** How many stock units one purchase unit contains. */
    conversionFactor: numeric("conversion_factor", { precision: 18, scale: 6 }).notNull(),
    minStock: qty("min_stock").notNull().default("0"),
    maxStock: qty("max_stock"),
    /** Weighted average cost per stock unit. */
    avgCost: money("avg_cost").notNull().default("0"),
    preferredSupplierId: uuid("preferred_supplier_id").references(() => suppliers.id),
    defaultLocationId: uuid("default_location_id").references(() => locations.id),
    trackExpiry: boolean("track_expiry").notNull().default(false),
    /** Days a fresh delivery or batch stays good; pre-fills the expiry date. */
    shelfLifeDays: integer("shelf_life_days"),
    /** Part of the short daily count (expensive or sensitive products). */
    quickCount: boolean("quick_count").notNull().default(false),
    trackingMethod: trackingMethod("tracking_method").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("products_org_sku_uq").on(t.organizationId, t.sku),
    index("products_category_idx").on(t.categoryId),
  ],
);

/* ───────────────────────── Stock ledger ───────────────────────── */

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    productId: uuid("product_id").notNull().references(() => products.id),
    type: movementType("type").notNull(),
    /** Signed quantity in the product's stock unit (+ in, − out). */
    quantity: qty("quantity").notNull(),
    unitCost: money("unit_cost").notNull(),
    /** Signed value of the movement (quantity × unit cost). */
    totalCost: money("total_cost").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    reference: text("reference"),
    userId: uuid("user_id").references(() => users.id),
    notes: text("notes"),
    sourceType: text("source_type"), // GOODS_RECEIPT | SALE | WASTE | COUNT | MANUAL …
    sourceId: uuid("source_id"),
    reversesMovementId: uuid("reverses_movement_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("mov_org_time_idx").on(t.organizationId, t.occurredAt),
    index("mov_product_time_idx").on(t.productId, t.occurredAt),
    index("mov_source_idx").on(t.sourceType, t.sourceId),
  ],
);

export const stockBalances = pgTable(
  "stock_balances",
  {
    productId: uuid("product_id").notNull().references(() => products.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    quantity: qty("quantity").notNull().default("0"),
    reserved: qty("reserved").notNull().default("0"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.locationId] })],
);

/** A received or produced quantity with a use-by date. Remaining quantity is estimated first-in first-out from the current stock. */
export const stockLots = pgTable(
  "stock_lots",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    productId: uuid("product_id").notNull().references(() => products.id),
    /** In stock units. */
    quantity: qty("quantity").notNull(),
    expiryDate: date("expiry_date").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    sourceType: text("source_type"),
    sourceId: uuid("source_id"),
    ...timestamps,
  },
  (t) => [index("lots_product_idx").on(t.productId, t.receivedAt)],
);

/* ───────────────────────── Purchasing ───────────────────────── */

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
    supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
    number: text("number").notNull(),
    status: poStatus("status").notNull().default("DRAFT"),
    expectedAt: date("expected_at"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id),
    ...timestamps,
  },
  (t) => [uniqueIndex("po_org_number_uq").on(t.organizationId, t.number)],
);

export const purchaseOrderItems = pgTable("purchase_order_items", {
  id: id(),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  /** Ordered in purchase units. */
  quantity: qty("quantity").notNull(),
  unitPrice: money("unit_price").notNull(),
  ...timestamps,
});

export const goodsReceipts = pgTable("goods_receipts", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
  purchaseOrderId: uuid("purchase_order_id").references(() => purchaseOrders.id),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  number: text("number").notNull(),
  status: receiptStatus("status").notNull().default("DRAFT"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  deliveryNoteUrl: text("delivery_note_url"),
  /** Set when the goods were paid on the spot (market purchase): CASH | CARD | TRANSFER | CHEQUE. */
  paymentMethod: text("payment_method"),
  paidAmount: money("paid_amount"),
  validatedBy: uuid("validated_by").references(() => users.id),
  validatedAt: timestamp("validated_at", { withTimezone: true }),
  notes: text("notes"),
  ...timestamps,
});

export const goodsReceiptItems = pgTable("goods_receipt_items", {
  id: id(),
  goodsReceiptId: uuid("goods_receipt_id").notNull().references(() => goodsReceipts.id),
  purchaseOrderItemId: uuid("purchase_order_item_id").references(() => purchaseOrderItems.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  /** All in purchase units. */
  orderedQuantity: qty("ordered_quantity"),
  receivedQuantity: qty("received_quantity").notNull(),
  damagedQuantity: qty("damaged_quantity").notNull().default("0"),
  unitPrice: money("unit_price").notNull(),
  expiryDate: date("expiry_date"),
  lotNumber: text("lot_number"),
  ...timestamps,
});

/* ───────────────────────── Recipes & menu ───────────────────────── */

export const menuItems = pgTable("menu_items", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  menuCategory: text("menu_category").notNull(),
  sellingPrice: money("selling_price").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  /** Shown to customers on the tablet menu. */
  description: text("description"),
  /** Changes with every new photo, so tablets load the new one. Null = no photo. */
  photoAt: timestamp("photo_at", { withTimezone: true }),
  ...timestamps,
});

/**
 * Dish photos, kept in the database (already shrunk by the browser to ~800 px),
 * so they work online without a separate file service.
 */
export const menuItemPhotos = pgTable("menu_item_photos", {
  menuItemId: uuid("menu_item_id").primaryKey().references(() => menuItems.id),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  mime: text("mime").notNull(),
  /** Base64 of the image bytes. */
  data: text("data").notNull(),
  ...timestamps,
});

export const recipes = pgTable("recipes", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  /** Null for sub-recipes (sauces, doughs…). */
  menuItemId: uuid("menu_item_id").references(() => menuItems.id),
  name: text("name").notNull(),
  isSubRecipe: boolean("is_sub_recipe").notNull().default(false),
  /** A preparation kept in stock: one recipe (its yield) makes outputQuantity stock units of this product. */
  outputProductId: uuid("output_product_id").references(() => products.id),
  outputQuantity: qty("output_quantity"),
  currentVersionId: uuid("current_version_id"),
  ...timestamps,
});

/** Immutable once a newer version exists — historical costing stays exact. */
export const recipeVersions = pgTable("recipe_versions", {
  id: id(),
  recipeId: uuid("recipe_id").notNull().references(() => recipes.id),
  version: integer("version").notNull(),
  yieldQuantity: qty("yield_quantity").notNull().default("1"), // portions produced
  wastePercent: numeric("waste_percent", { precision: 6, scale: 3 }).notNull().default("0"),
  prepTimeMinutes: integer("prep_time_minutes"),
  instructions: text("instructions"),
  ...timestamps,
});

export const recipeItems = pgTable("recipe_items", {
  id: id(),
  recipeVersionId: uuid("recipe_version_id").notNull().references(() => recipeVersions.id),
  /** Exactly one of productId / subRecipeId is set. */
  productId: uuid("product_id").references(() => products.id),
  subRecipeId: uuid("sub_recipe_id").references(() => recipes.id),
  /** In the product's stock unit, or in portions of the sub-recipe. */
  quantity: qty("quantity").notNull(),
  wastePercent: numeric("waste_percent", { precision: 6, scale: 3 }).notNull().default("0"),
  ...timestamps,
});

/* ───────────────────────── Sales & POS ───────────────────────── */

export const posIntegrations = pgTable("pos_integrations", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
  provider: text("provider").notNull(), // MANUAL | CSV | <provider key>
  status: text("status").notNull().default("NOT_CONFIGURED"),
  /** When stock is deducted: ORDER_COMPLETED (default) | ORDER_CREATED | ORDER_PREPARED */
  deductionPolicy: text("deduction_policy").notNull().default("ORDER_COMPLETED"),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  ...timestamps,
});

export const posProductMappings = pgTable(
  "pos_product_mappings",
  {
    id: id(),
    posIntegrationId: uuid("pos_integration_id").notNull().references(() => posIntegrations.id),
    externalProductId: text("external_product_id").notNull(),
    externalName: text("external_name"),
    menuItemId: uuid("menu_item_id").references(() => menuItems.id),
    productId: uuid("product_id").references(() => products.id),
    ...timestamps,
  },
  (t) => [uniqueIndex("pos_map_uq").on(t.posIntegrationId, t.externalProductId)],
);

/** Raw inbound POS events. idempotency_key makes double-processing impossible. */
export const posEvents = pgTable(
  "pos_events",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    posIntegrationId: uuid("pos_integration_id").references(() => posIntegrations.id),
    idempotencyKey: text("idempotency_key").notNull(),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("RECEIVED"), // RECEIVED | PROCESSED | FAILED
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("pos_events_idem_uq").on(t.organizationId, t.idempotencyKey)],
);

export const sales = pgTable(
  "sales",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
    source: text("source").notNull().default("MANUAL"), // MANUAL | CSV | POS
    externalId: text("external_id"),
    status: saleStatus("status").notNull().default("COMPLETED"),
    total: money("total").notNull(),
    soldAt: timestamp("sold_at", { withTimezone: true }).notNull(),
    /** Filled by the built-in till. CASH | CARD */
    paymentMethod: text("payment_method"),
    /** SUR_PLACE | EMPORTER */
    orderType: text("order_type"),
    tableLabel: text("table_label"),
    cashReceived: money("cash_received"),
    /** Ticket number of the day, starting at 1. */
    ticketNumber: integer("ticket_number"),
    /** Discount given at the till, already taken out of `total`. */
    discountAmount: money("discount_amount").notNull().default("0"),
    discountLabel: text("discount_label"),
    userId: uuid("user_id").references(() => users.id),
    ...timestamps,
  },
  (t) => [
    index("sales_org_time_idx").on(t.organizationId, t.soldAt),
    // Importing the same ticket twice must not count it twice.
    uniqueIndex("sales_external_uq").on(t.organizationId, t.source, t.externalId),
  ],
);

export const saleItems = pgTable("sale_items", {
  id: id(),
  saleId: uuid("sale_id").notNull().references(() => sales.id),
  menuItemId: uuid("menu_item_id").references(() => menuItems.id),
  /** Recipe version used at the time of sale → exact historical costing. */
  recipeVersionId: uuid("recipe_version_id").references(() => recipeVersions.id),
  quantity: qty("quantity").notNull(),
  unitPrice: money("unit_price").notNull(),
  /** Menu price before a ticket discount; unit_price is what was really charged. */
  listPrice: money("list_price"),
  refundedQuantity: qty("refunded_quantity").notNull().default("0"),
  ...timestamps,
});

/* ───────────────────────── Waste, counts, alerts, audit ───────────────────────── */

export const wasteRecords = pgTable("waste_records", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  quantity: qty("quantity").notNull(),
  reason: wasteReason("reason").notNull(),
  estimatedLoss: money("estimated_loss").notNull(),
  responsibleUserId: uuid("responsible_user_id").references(() => users.id),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  notes: text("notes"),
  ...timestamps,
});

export const inventoryCounts = pgTable("inventory_counts", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  categoryId: uuid("category_id").references(() => categories.id), // partial count
  /** True when only the stock of `locationId` was counted (chambre froide seule…). */
  oneLocation: boolean("one_location").notNull().default(false),
  status: countStatus("status").notNull().default("IN_PROGRESS"),
  startedBy: uuid("started_by").references(() => users.id),
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  ...timestamps,
});

export const inventoryCountItems = pgTable("inventory_count_items", {
  id: id(),
  inventoryCountId: uuid("inventory_count_id").notNull().references(() => inventoryCounts.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  expectedQuantity: qty("expected_quantity").notNull(),
  countedQuantity: qty("counted_quantity"),
  discrepancyReason: text("discrepancy_reason"),
  ...timestamps,
});

export const alerts = pgTable("alerts", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  type: text("type").notNull(), // LOW_STOCK | OUT_OF_STOCK | EXPIRING | …
  severity: alertSeverity("severity").notNull(),
  title: text("title").notNull(),
  productId: uuid("product_id").references(() => products.id),
  link: text("link"),
  readAt: timestamp("read_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  ...timestamps,
});

/* ───────────────────────── Charges (expenses) ───────────────────────── */

export const expenseFrequency = pgEnum("expense_frequency", ["ONE_OFF", "DAILY", "WEEKLY", "MONTHLY"]);
export const paymentMethod = pgEnum("payment_method", ["CASH", "CARD", "TRANSFER", "CHEQUE"]);

export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    /** FIXED (loyer, internet…) or VARIABLE (gaz, transport, petites dépenses…) */
    kind: text("kind").notNull().default("VARIABLE"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("expense_cat_org_key_uq").on(t.organizationId, t.key)],
);

/** Template for charges that repeat (loyer, électricité, abonnement caisse…). */
export const recurringExpenses = pgTable("recurring_expenses", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
  categoryId: uuid("category_id").notNull().references(() => expenseCategories.id),
  label: text("label").notNull(),
  amount: money("amount").notNull(),
  frequency: expenseFrequency("frequency").notNull(),
  dayOfMonth: integer("day_of_month"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  isActive: boolean("is_active").notNull().default(true),
  ...timestamps,
});

/** Every charge actually incurred. Salaries live in salary_payments, not here. */
export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
    categoryId: uuid("category_id").notNull().references(() => expenseCategories.id),
    label: text("label").notNull(),
    amount: money("amount").notNull(),
    expenseDate: date("expense_date").notNull(),
    /** MONTHLY charges are spread over the days of their month in daily profit. */
    frequency: expenseFrequency("frequency").notNull().default("ONE_OFF"),
    paymentMethod: paymentMethod("payment_method").notNull().default("CASH"),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    recurringExpenseId: uuid("recurring_expense_id").references(() => recurringExpenses.id),
    reference: text("reference"),
    notes: text("notes"),
    /** Maintenance: the equipment repaired or serviced, free text (« Machine à café », « Frigo »…). */
    maintenanceItem: text("maintenance_item"),
    createdBy: uuid("created_by").references(() => users.id),
    ...timestamps,
  },
  (t) => [
    index("expenses_org_date_idx").on(t.organizationId, t.expenseDate),
    // One generated charge per template and per date.
    uniqueIndex("expenses_recurring_uq").on(t.recurringExpenseId, t.expenseDate),
  ],
);

/* ───────────────────────── Personnel & salaires ───────────────────────── */

export const contractType = pgEnum("contract_type", ["CDI", "CDD", "EXTRA", "STAGE"]);
export const payType = pgEnum("pay_type", ["MONTHLY", "DAILY"]);

export const employees = pgTable(
  "employees",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
    userId: uuid("user_id").references(() => users.id),
    fullName: text("full_name").notNull(),
    position: text("position").notNull(), // Serveur, Cuisinier, Barista…
    phone: text("phone"),
    cin: text("cin"),
    cnssNumber: text("cnss_number"),
    contractType: contractType("contract_type").notNull().default("CDI"),
    payType: payType("pay_type").notNull().default("MONTHLY"),
    /** Monthly gross for MONTHLY, amount per day worked for DAILY. */
    baseSalary: money("base_salary").notNull(),
    /** Declared to CNSS: payslip carries CNSS, AMO and IR. */
    isDeclared: boolean("is_declared").notNull().default(false),
    dependents: integer("dependents").notNull().default(0),
    hireDate: date("hire_date").notNull(),
    endDate: date("end_date"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("employees_org_idx").on(t.organizationId)],
);

/** Days worked by daily-paid staff (extras). */
export const employeeWorkdays = pgTable(
  "employee_workdays",
  {
    id: id(),
    employeeId: uuid("employee_id").notNull().references(() => employees.id),
    workDate: date("work_date").notNull(),
    amount: money("amount").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("workday_uq").on(t.employeeId, t.workDate)],
);

/** Avances sur salaire — deducted from the next payslip. */
export const salaryAdvances = pgTable("salary_advances", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  amount: money("amount").notNull(),
  advanceDate: date("advance_date").notNull(),
  paymentMethod: paymentMethod("payment_method").notNull().default("CASH"),
  notes: text("notes"),
  settledInPaymentId: uuid("settled_in_payment_id"),
  ...timestamps,
});

export const salaryStatus = pgEnum("salary_status", ["DRAFT", "PAID"]);

/** One payslip per employee per month. net = base + bonus − deductions − advances. */
export const salaryPayments = pgTable(
  "salary_payments",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    employeeId: uuid("employee_id").notNull().references(() => employees.id),
    periodMonth: date("period_month").notNull(), // first day of the month
    baseAmount: money("base_amount").notNull(),
    bonuses: money("bonuses").notNull().default("0"),
    deductions: money("deductions").notNull().default("0"),
    advancesDeducted: money("advances_deducted").notNull().default("0"),
    cnss: money("cnss").notNull().default("0"),
    amo: money("amo").notNull().default("0"),
    incomeTax: money("income_tax").notNull().default("0"),
    employerCost: money("employer_cost").notNull().default("0"),
    netPaid: money("net_paid").notNull(),
    status: salaryStatus("status").notNull().default("DRAFT"),
    paidAt: date("paid_at"),
    paymentMethod: paymentMethod("payment_method"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [uniqueIndex("salary_emp_period_uq").on(t.employeeId, t.periodMonth)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    userId: uuid("user_id").references(() => users.id),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    data: jsonb("data"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_org_time_idx").on(t.organizationId, t.createdAt)],
);

/**
 * Barcodes printed on what arrives: a single bottle and a pack of 12 of the
 * same water carry different codes, so each code says how many stock units
 * one scan adds (1 bottle, 12 bottles, 1 000 g…).
 */
export const productBarcodes = pgTable(
  "product_barcodes",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    productId: uuid("product_id").notNull().references(() => products.id),
    code: text("code").notNull(),
    /** Stock units (g, ml, pc) added or removed by one scan. */
    unitsPerScan: qty("units_per_scan").notNull(),
    /** What the code is on, e.g. "Pack 12 × 50 cl" or "Bouteille". */
    label: text("label").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("product_barcodes_org_code_uq").on(t.organizationId, t.code)],
);

/**
 * Orders placed by customers on the tablet menu. Nothing leaves the stock here:
 * the till turns an order into a sale when it is paid.
 */
export const customerOrders = pgTable(
  "customer_orders",
  {
    id: id(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id),
    /** Number of the day shown to the customer, starting at 1. */
    number: integer("number").notNull(),
    /** PENDING | PAID | CANCELLED */
    status: text("status").notNull().default("PENDING"),
    /** SUR_PLACE | EMPORTER */
    orderType: text("order_type").notNull(),
    tableLabel: text("table_label"),
    lines: jsonb("lines").$type<{ menuItemId: string; name: string; quantity: number; unitPrice: number }[]>().notNull(),
    total: money("total").notNull(),
    saleId: uuid("sale_id").references(() => sales.id),
    ...timestamps,
  },
  (t) => [index("customer_orders_org_status_idx").on(t.organizationId, t.status, t.createdAt)],
);

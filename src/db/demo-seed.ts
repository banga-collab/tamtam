/**
 * DEMO DATA ONLY. Creates an organization flagged is_demo = true with a café
 * catalogue and 30 days of simulated activity. All stock is written through the
 * real ledger service (postMovements), so balances, costs and dashboard
 * figures are derived exactly as they will be with production data.
 */
import { eq } from "drizzle-orm";
import type { Database } from "./client";
import * as s from "./schema";
import { inArray } from "drizzle-orm";
import { postMovements, type MovementInput } from "@/domain/stock";
import { hashPassword } from "@/domain/passwords";
import { expandRecipe, type RecipeBook } from "@/domain/recipes";
import { SYSTEM_UNITS, purchasePriceToStockCost } from "@/domain/units";

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CATEGORIES = [
  ["BEVERAGES", "Boissons"],
  ["RAW", "Matières premières"],
  ["PRODUCE", "Fruits & légumes"],
  ["DAIRY", "Produits laitiers & œufs"],
  ["MEAT_FISH", "Viandes & poissons"],
  ["PREPARED", "Produits préparés"],
  ["PACKAGING", "Emballages & consommables"],
  ["EQUIPMENT", "Matériel réutilisable"],
  ["CLEANING", "Produits d'entretien"],
  ["OTHER", "Autres"],
] as const;

const ROLES: [string, string, string[]][] = [
  ["OWNER", "Propriétaire", ["*"]],
  ["ADMIN", "Administrateur", ["*"]],
  ["MANAGER", "Manager", ["stock", "purchases", "recipes", "sales", "finance", "reports"]],
  ["STOCK_MANAGER", "Responsable stock", ["stock", "purchases"]],
  ["CASHIER", "Caissier", ["sales"]],
  ["KITCHEN", "Cuisine", ["stock", "recipes"]],
  ["ACCOUNTANT", "Comptable", ["finance", "payroll", "reports"]],
];

type P = {
  key: string; name: string; sku: string; cat: string; unit: string; buy: string; factor: number;
  price: number; min: number; max: number; track: (typeof s.trackingMethod.enumValues)[number];
  supplier: number; loc: number; expiry?: boolean; daily?: number;
};

// price = price per purchase unit (MAD)
const PRODUCTS: P[] = [
  // Boissons & café
  { key: "coffee", name: "Café en grains Arabica", sku: "RAW-001", cat: "RAW", unit: "g", buy: "Sac 1 kg", factor: 1000, price: 180, min: 2000, max: 8000, track: "RECIPE_INGREDIENT", supplier: 0, loc: 0 },
  { key: "milk", name: "Lait entier UHT", sku: "DAI-001", cat: "DAIRY", unit: "ml", buy: "Carton 12 × 1 L", factor: 12000, price: 132, min: 12000, max: 48000, track: "RECIPE_INGREDIENT", supplier: 1, loc: 1, expiry: true },
  { key: "sugar", name: "Sucre semoule", sku: "RAW-002", cat: "RAW", unit: "g", buy: "Sac 5 kg", factor: 5000, price: 45, min: 3000, max: 15000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "tea", name: "Thé vert gunpowder", sku: "RAW-003", cat: "RAW", unit: "g", buy: "Paquet 500 g", factor: 500, price: 45, min: 500, max: 2500, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "mint", name: "Menthe fraîche", sku: "PRO-001", cat: "PRODUCE", unit: "g", buy: "Lot 1 kg", factor: 1000, price: 25, min: 500, max: 2000, track: "RECIPE_INGREDIENT", supplier: 3, loc: 1, expiry: true },
  { key: "orange", name: "Oranges à jus", sku: "PRO-002", cat: "PRODUCE", unit: "g", buy: "Caisse 20 kg", factor: 20000, price: 140, min: 8000, max: 40000, track: "RECIPE_INGREDIENT", supplier: 3, loc: 1, expiry: true },
  { key: "water", name: "Eau minérale 50 cl", sku: "BEV-001", cat: "BEVERAGES", unit: "pc", buy: "Pack 12", factor: 12, price: 36, min: 24, max: 120, track: "DIRECT_UNIT", supplier: 0, loc: 0 },
  // Petit-déjeuner marocain
  { key: "flour", name: "Farine de blé T55", sku: "RAW-010", cat: "RAW", unit: "g", buy: "Sac 25 kg", factor: 25000, price: 190, min: 8000, max: 50000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "semolina", name: "Semoule fine", sku: "RAW-011", cat: "RAW", unit: "g", buy: "Sac 25 kg", factor: 25000, price: 230, min: 8000, max: 50000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "oil", name: "Huile de table", sku: "RAW-012", cat: "RAW", unit: "ml", buy: "Bidon 5 L", factor: 5000, price: 90, min: 3000, max: 20000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "olive", name: "Huile d'olive (zite)", sku: "RAW-013", cat: "RAW", unit: "ml", buy: "Bidon 5 L", factor: 5000, price: 350, min: 2000, max: 10000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "butter", name: "Beurre doux", sku: "DAI-004", cat: "DAIRY", unit: "g", buy: "Bloc 1 kg", factor: 1000, price: 95, min: 2000, max: 8000, track: "RECIPE_INGREDIENT", supplier: 1, loc: 1, expiry: true },
  { key: "honey", name: "Miel", sku: "RAW-014", cat: "RAW", unit: "g", buy: "Pot 1 kg", factor: 1000, price: 120, min: 1500, max: 6000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "amlou", name: "Amlou", sku: "RAW-015", cat: "RAW", unit: "g", buy: "Pot 1 kg", factor: 1000, price: 180, min: 1500, max: 5000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "fava", name: "Fèves sèches cassées", sku: "RAW-016", cat: "RAW", unit: "g", buy: "Sac 5 kg", factor: 5000, price: 120, min: 2000, max: 10000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "nutella", name: "Pâte à tartiner", sku: "RAW-017", cat: "RAW", unit: "g", buy: "Pot 3 kg", factor: 3000, price: 330, min: 1000, max: 6000, track: "RECIPE_INGREDIENT", supplier: 2, loc: 0 },
  { key: "vqr", name: "Fromage fondu en portions", sku: "DAI-005", cat: "DAIRY", unit: "pc", buy: "Boîte 24 portions", factor: 24, price: 30, min: 48, max: 240, track: "RECIPE_INGREDIENT", supplier: 1, loc: 1 },
  { key: "yogurt", name: "Yaourt nature", sku: "DAI-006", cat: "DAIRY", unit: "g", buy: "Seau 5 kg", factor: 5000, price: 90, min: 2000, max: 10000, track: "RECIPE_INGREDIENT", supplier: 1, loc: 1, expiry: true },
  // Œufs, fromages, viandes, poissons
  { key: "eggs", name: "Œufs frais", sku: "DAI-002", cat: "DAIRY", unit: "pc", buy: "Plateau 30", factor: 30, price: 42, min: 90, max: 360, track: "RECIPE_INGREDIENT", supplier: 1, loc: 1, expiry: true },
  { key: "cheese", name: "Fromage edam râpé", sku: "DAI-003", cat: "DAIRY", unit: "g", buy: "Sachet 2 kg", factor: 2000, price: 190, min: 1500, max: 6000, track: "RECIPE_INGREDIENT", supplier: 1, loc: 1, expiry: true },
  { key: "khlii", name: "Khlii", sku: "MEA-002", cat: "MEAT_FISH", unit: "g", buy: "Bocal 1 kg", factor: 1000, price: 220, min: 800, max: 4000, track: "RECIPE_INGREDIENT", supplier: 4, loc: 1 },
  { key: "salmon", name: "Saumon fumé", sku: "FIS-001", cat: "MEAT_FISH", unit: "g", buy: "Plaque 1 kg", factor: 1000, price: 260, min: 1000, max: 4000, track: "RECIPE_INGREDIENT", supplier: 4, loc: 1, expiry: true },
  { key: "ham", name: "Jambon de dinde", sku: "MEA-003", cat: "MEAT_FISH", unit: "g", buy: "Paquet 1 kg", factor: 1000, price: 110, min: 1000, max: 4000, track: "RECIPE_INGREDIENT", supplier: 4, loc: 1, expiry: true },
  { key: "chicken", name: "Blanc de poulet", sku: "MEA-001", cat: "MEAT_FISH", unit: "g", buy: "Colis 5 kg", factor: 5000, price: 325, min: 2000, max: 10000, track: "RECIPE_INGREDIENT", supplier: 4, loc: 2, expiry: true },
  { key: "mince", name: "Viande hachée", sku: "MEA-004", cat: "MEAT_FISH", unit: "g", buy: "Colis 2 kg", factor: 2000, price: 200, min: 1000, max: 6000, track: "RECIPE_INGREDIENT", supplier: 4, loc: 2, expiry: true },
  // Fruits & légumes
  { key: "tomato", name: "Tomates", sku: "PRO-004", cat: "PRODUCE", unit: "g", buy: "Caisse 10 kg", factor: 10000, price: 70, min: 3000, max: 12000, track: "RECIPE_INGREDIENT", supplier: 3, loc: 1, expiry: true },
  { key: "lettuce", name: "Laitue", sku: "PRO-003", cat: "PRODUCE", unit: "g", buy: "Cagette 5 kg", factor: 5000, price: 60, min: 1000, max: 5000, track: "RECIPE_INGREDIENT", supplier: 3, loc: 1, expiry: true },
  { key: "avocado", name: "Avocats", sku: "PRO-005", cat: "PRODUCE", unit: "g", buy: "Caisse 4 kg", factor: 4000, price: 120, min: 1500, max: 8000, track: "RECIPE_INGREDIENT", supplier: 3, loc: 1, expiry: true },
  // Boulangerie
  { key: "croissant", name: "Croissant pur beurre (surgelé)", sku: "PRE-001", cat: "PREPARED", unit: "pc", buy: "Carton 60", factor: 60, price: 210, min: 40, max: 240, track: "RECIPE_INGREDIENT", supplier: 5, loc: 2, expiry: true },
  { key: "toast", name: "Pain de mie (tranches)", sku: "PRE-002", cat: "PREPARED", unit: "pc", buy: "Paquet 20 tranches", factor: 20, price: 18, min: 40, max: 160, track: "RECIPE_INGREDIENT", supplier: 5, loc: 0 },
  // Emballages, matériel, entretien
  { key: "cup", name: "Gobelet carton 25 cl", sku: "PAC-001", cat: "PACKAGING", unit: "pc", buy: "Carton 1000", factor: 1000, price: 450, min: 300, max: 2000, track: "CONSUMABLE", supplier: 6, loc: 0 },
  { key: "box", name: "Boîte à emporter kraft", sku: "PAC-003", cat: "PACKAGING", unit: "pc", buy: "Carton 300", factor: 300, price: 270, min: 100, max: 600, track: "CONSUMABLE", supplier: 6, loc: 0 },
  { key: "napkin", name: "Serviettes papier", sku: "PAC-002", cat: "PACKAGING", unit: "pc", buy: "Carton 2000", factor: 2000, price: 120, min: 500, max: 4000, track: "CONSUMABLE", supplier: 6, loc: 0 },
  { key: "ceramic", name: "Tasse céramique 20 cl", sku: "EQP-001", cat: "EQUIPMENT", unit: "pc", buy: "Carton 24", factor: 24, price: 480, min: 80, max: 120, track: "REUSABLE_ASSET", supplier: 6, loc: 3 },
  { key: "glass", name: "Verre à thé", sku: "EQP-002", cat: "EQUIPMENT", unit: "pc", buy: "Carton 36", factor: 36, price: 360, min: 90, max: 144, track: "REUSABLE_ASSET", supplier: 6, loc: 3 },
  { key: "plate", name: "Assiette plate 26 cm", sku: "EQP-003", cat: "EQUIPMENT", unit: "pc", buy: "Carton 12", factor: 12, price: 300, min: 60, max: 96, track: "REUSABLE_ASSET", supplier: 6, loc: 3 },
  { key: "detergent", name: "Liquide vaisselle pro", sku: "CLE-001", cat: "CLEANING", unit: "ml", buy: "Bidon 5 L", factor: 5000, price: 95, min: 2000, max: 15000, track: "MANUAL_ONLY", supplier: 6, loc: 0, daily: 250 },
];

const SUPPLIERS = [
  { name: "Atlas Distribution", contactName: "Youssef Amrani", phone: "+212 5 28 00 11 22", email: "commandes@atlas-distrib.example", paymentTerms: "30 jours fin de mois", leadTimeDays: 2, days: [1, 4] },
  { name: "Laiterie du Souss", contactName: "Fatima Zahra B.", phone: "+212 5 28 33 44 55", email: "pro@laiterie-souss.example", paymentTerms: "15 jours", leadTimeDays: 1, days: [1, 3, 5] },
  { name: "Épicerie Gros Agadir", contactName: "Hassan Idrissi", phone: "+212 6 61 22 33 44", email: "contact@epicerie-gros.example", paymentTerms: "Comptant", leadTimeDays: 2, days: [2, 5] },
  { name: "Primeurs Inezgane", contactName: "Mustapha O.", phone: "+212 6 70 11 22 33", email: null, paymentTerms: "Comptant", leadTimeDays: 1, days: [1, 2, 3, 4, 5, 6] },
  { name: "Boucherie & Marée Al Baraka", contactName: "Rachid E.", phone: "+212 6 62 44 55 66", email: "ventes@albaraka.example", paymentTerms: "15 jours", leadTimeDays: 1, days: [2, 5] },
  { name: "Boulangerie Centrale", contactName: "Nadia K.", phone: "+212 5 28 77 88 99", email: null, paymentTerms: "Hebdomadaire", leadTimeDays: 1, days: [0, 1, 2, 3, 4, 5, 6] },
  { name: "HoReCa Équipement", contactName: "Karim T.", phone: "+212 5 22 10 20 30", email: "service@horeca-eq.example", paymentTerms: "30 jours", leadTimeDays: 5, days: [3] },
];

const LOCATIONS = [
  ["Réserve sèche", "STORAGE"],
  ["Chambre froide", "COLD_ROOM"],
  ["Congélateur", "FREEZER"],
  ["Salle & bar", "BAR"],
] as const;

type Line = { p?: string; sub?: string; q: number; w?: number };

// Sub-recipes made in-house (yield = portions per batch)
const SUBS: { name: string; yield: number; lines: Line[] }[] = [
  { name: "Pâte à msemen", yield: 10, lines: [{ p: "flour", q: 500 }, { p: "semolina", q: 300 }, { p: "oil", q: 80 }, { p: "butter", q: 50 }] },
  { name: "Pâte à harcha", yield: 12, lines: [{ p: "semolina", q: 600 }, { p: "butter", q: 120 }, { p: "milk", q: 300 }, { p: "sugar", q: 40 }] },
  { name: "Pâte à beghrir", yield: 20, lines: [{ p: "semolina", q: 400 }, { p: "flour", q: 100 }, { p: "sugar", q: 20 }] },
  { name: "Bissara (base)", yield: 10, lines: [{ p: "fava", q: 600 }, { p: "olive", q: 100 }] },
];

// Menu = articles of the current till (names & prices from the Clyo screen).
// Drinks are not on the captured screen: demo prices, to be corrected.
const MENU: { name: string; cat: string; price: number; mean: number; lines: Line[]; prep?: number }[] = [
  { name: "Omelette nature", cat: "Œufs", price: 15, mean: 6, prep: 5, lines: [{ p: "eggs", q: 3 }, { p: "oil", q: 10 }] },
  { name: "Œuf au plat", cat: "Œufs", price: 15, mean: 5, prep: 4, lines: [{ p: "eggs", q: 2 }, { p: "oil", q: 10 }] },
  { name: "Omelette tomates", cat: "Œufs", price: 20, mean: 4, prep: 6, lines: [{ p: "eggs", q: 3 }, { p: "tomato", q: 80, w: 10 }, { p: "oil", q: 10 }] },
  { name: "Omelette brouillée", cat: "Œufs", price: 15, mean: 3, prep: 5, lines: [{ p: "eggs", q: 3 }, { p: "butter", q: 10 }] },
  { name: "Omelette fromage", cat: "Œufs", price: 25, mean: 5, prep: 6, lines: [{ p: "eggs", q: 3 }, { p: "cheese", q: 40 }, { p: "oil", q: 10 }] },
  { name: "Omelette khlii", cat: "Œufs", price: 25, mean: 4, prep: 6, lines: [{ p: "eggs", q: 3 }, { p: "khlii", q: 40 }] },
  { name: "Croissant veggie", cat: "Croissants & toasts", price: 20, mean: 3, prep: 4, lines: [{ p: "croissant", q: 1 }, { p: "avocado", q: 40, w: 20 }, { p: "tomato", q: 30, w: 10 }, { p: "lettuce", q: 15, w: 15 }, { p: "cheese", q: 20 }] },
  { name: "Croissant saumon", cat: "Croissants & toasts", price: 25, mean: 3, prep: 4, lines: [{ p: "croissant", q: 1 }, { p: "salmon", q: 40 }, { p: "cheese", q: 15 }] },
  { name: "Croissant jambon", cat: "Croissants & toasts", price: 25, mean: 3, prep: 4, lines: [{ p: "croissant", q: 1 }, { p: "ham", q: 40 }, { p: "cheese", q: 20 }] },
  { name: "Viennoiserie", cat: "Croissants & toasts", price: 8, mean: 9, lines: [{ p: "croissant", q: 1 }, { p: "napkin", q: 1 }] },
  { name: "Toast grillé", cat: "Croissants & toasts", price: 10, mean: 4, prep: 3, lines: [{ p: "toast", q: 2 }, { p: "butter", q: 10 }] },
  { name: "Toast jambon", cat: "Croissants & toasts", price: 25, mean: 3, prep: 4, lines: [{ p: "toast", q: 2 }, { p: "ham", q: 50 }, { p: "cheese", q: 30 }] },
  { name: "Toast saumon", cat: "Croissants & toasts", price: 25, mean: 3, prep: 4, lines: [{ p: "toast", q: 2 }, { p: "salmon", q: 40 }, { p: "avocado", q: 30, w: 20 }] },
  { name: "Toast veggie", cat: "Croissants & toasts", price: 20, mean: 3, prep: 4, lines: [{ p: "toast", q: 2 }, { p: "avocado", q: 50, w: 20 }, { p: "tomato", q: 40, w: 10 }, { p: "lettuce", q: 15, w: 15 }] },
  { name: "Bissara", cat: "Marocain", price: 20, mean: 4, prep: 3, lines: [{ sub: "Bissara (base)", q: 1 }, { p: "olive", q: 10 }] },
  { name: "Msemen nature", cat: "Marocain", price: 10, mean: 12, prep: 4, lines: [{ sub: "Pâte à msemen", q: 1 }] },
  { name: "Harcha", cat: "Marocain", price: 8, mean: 10, prep: 3, lines: [{ sub: "Pâte à harcha", q: 1 }] },
  { name: "Beghrir", cat: "Marocain", price: 5, mean: 10, prep: 2, lines: [{ sub: "Pâte à beghrir", q: 1 }] },
  { name: "Croque beldi", cat: "Marocain", price: 20, mean: 4, prep: 6, lines: [{ sub: "Pâte à msemen", q: 1 }, { p: "khlii", q: 30 }, { p: "cheese", q: 30 }] },
  { name: "Amlou", cat: "Accompagnements", price: 8, mean: 8, lines: [{ p: "amlou", q: 30 }] },
  { name: "Miel", cat: "Accompagnements", price: 6, mean: 8, lines: [{ p: "honey", q: 30 }] },
  { name: "Beurre", cat: "Accompagnements", price: 6, mean: 6, lines: [{ p: "butter", q: 20 }] },
  { name: "Zite (huile d'olive)", cat: "Accompagnements", price: 6, mean: 6, lines: [{ p: "olive", q: 30 }] },
  { name: "Fromage fondu", cat: "Accompagnements", price: 2, mean: 6, lines: [{ p: "vqr", q: 1 }] },
  { name: "Pâte à tartiner", cat: "Accompagnements", price: 10, mean: 3, lines: [{ p: "nutella", q: 40 }] },
  { name: "Yaourt", cat: "Accompagnements", price: 20, mean: 3, lines: [{ p: "yogurt", q: 200 }, { p: "honey", q: 15 }] },
  { name: "Supplément fromage", cat: "Suppléments", price: 10, mean: 2, lines: [{ p: "cheese", q: 30 }] },
  { name: "Supplément viande", cat: "Suppléments", price: 20, mean: 1, lines: [{ p: "mince", q: 60 }] },
  { name: "Supplément poulet", cat: "Suppléments", price: 15, mean: 1, lines: [{ p: "chicken", q: 60 }] },
  { name: "Supplément saumon", cat: "Suppléments", price: 25, mean: 1, lines: [{ p: "salmon", q: 40 }] },
  { name: "Café noir", cat: "Boissons", price: 12, mean: 25, prep: 2, lines: [{ p: "coffee", q: 9 }, { p: "sugar", q: 5 }] },
  { name: "Café au lait", cat: "Boissons", price: 15, mean: 25, prep: 3, lines: [{ p: "coffee", q: 10 }, { p: "milk", q: 120 }, { p: "sugar", q: 5 }] },
  { name: "Café à emporter", cat: "Boissons", price: 15, mean: 6, prep: 3, lines: [{ p: "coffee", q: 10 }, { p: "milk", q: 120 }, { p: "sugar", q: 5 }, { p: "cup", q: 1 }] },
  { name: "Thé à la menthe", cat: "Boissons", price: 15, mean: 20, prep: 5, lines: [{ p: "tea", q: 4 }, { p: "mint", q: 8, w: 10 }, { p: "sugar", q: 15 }] },
  { name: "Jus d'orange pressé", cat: "Boissons", price: 20, mean: 10, prep: 4, lines: [{ p: "orange", q: 450, w: 5 }] },
  { name: "Eau minérale 50 cl", cat: "Boissons", price: 8, mean: 8, lines: [{ p: "water", q: 1 }] },
];

export async function seedDemo(db: Database, now = new Date()) {
  const rand = rng(20261218);
  const between = (a: number, b: number) => a + rand() * (b - a);

  const [org] = await db.insert(s.organizations).values({ name: "Café Atlas (démo)", isDemo: true }).returning();
  const [resto] = await db.insert(s.restaurants).values({ organizationId: org.id, name: "Café Atlas — Agadir Centre" }).returning();
  const locs = await db.insert(s.locations).values(LOCATIONS.map(([name, kind]) => ({ organizationId: org.id, restaurantId: resto.id, name, kind }))).returning();

  const roles = await db.insert(s.roles).values(ROLES.map(([key, name, permissions]) => ({ organizationId: org.id, key, name, permissions }))).returning();
  const roleId = (k: string) => roles.find((r) => r.key === k)!.id;
  // Demo sign-in only. Shown on the sign-in page while the organisation is a demo.
  const passwordHash = hashPassword(process.env.DEMO_PASSWORD || "demo1234");
  const [owner] = await db.insert(s.users).values([
    { organizationId: org.id, roleId: roleId("OWNER"), name: "Salma Benali", email: "owner@demo.restaurantos.test", passwordHash },
  ]).returning();
  const staff = await db.insert(s.users).values([
    { organizationId: org.id, roleId: roleId("STOCK_MANAGER"), name: "Omar Haddad", email: "stock@demo.restaurantos.test", passwordHash },
    { organizationId: org.id, roleId: roleId("KITCHEN"), name: "Imane Lahlou", email: "cuisine@demo.restaurantos.test", passwordHash },
    { organizationId: org.id, roleId: roleId("CASHIER"), name: "Ayoub Mansouri", email: "caisse@demo.restaurantos.test", passwordHash },
  ]).returning();

  const cats = await db.insert(s.categories).values(CATEGORIES.map(([key, name], i) => ({ organizationId: org.id, key, name, sortOrder: i }))).returning();
  const units = await db.insert(s.units).values(SYSTEM_UNITS.map((u) => ({ code: u.code, name: u.name, dimension: u.dimension, factorToBase: String(u.factorToBase) }))).returning();
  const sups = await db.insert(s.suppliers).values(SUPPLIERS.map(({ days: _d, ...x }) => ({ ...x, organizationId: org.id }))).returning();

  const prodRows = await db.insert(s.products).values(PRODUCTS.map((p) => ({
    organizationId: org.id,
    categoryId: cats.find((c) => c.key === p.cat)!.id,
    name: p.name,
    sku: p.sku,
    stockUnitId: units.find((u) => u.code === p.unit)!.id,
    purchaseUnitLabel: p.buy,
    conversionFactor: String(p.factor),
    minStock: String(p.min),
    maxStock: String(p.max),
    preferredSupplierId: sups[p.supplier].id,
    defaultLocationId: locs[p.loc].id,
    trackExpiry: !!p.expiry,
    trackingMethod: p.track,
  }))).returning();
  const pid = new Map(PRODUCTS.map((p, i) => [p.key, prodRows[i].id]));
  const pdef = new Map(PRODUCTS.map((p, i) => [prodRows[i].id, p]));

  // Recipes (version 1)
  const book: RecipeBook = new Map();
  async function createRecipe(name: string, lines: Line[], opts: { menuItemId?: string; yield?: number; prep?: number; sub?: boolean }) {
    const [r] = await db.insert(s.recipes).values({ organizationId: org.id, name, menuItemId: opts.menuItemId, isSubRecipe: !!opts.sub }).returning();
    const [v] = await db.insert(s.recipeVersions).values({ recipeId: r.id, version: 1, yieldQuantity: String(opts.yield ?? 1), prepTimeMinutes: opts.prep }).returning();
    await db.update(s.recipes).set({ currentVersionId: v.id }).where(eq(s.recipes.id, r.id));
    const resolved = lines.map((l) => ({
      productId: l.p ? pid.get(l.p)! : undefined,
      subRecipeId: l.sub ? recipeIdsByName.get(l.sub)! : undefined,
      quantity: l.q,
      wastePercent: l.w ?? 0,
    }));
    await db.insert(s.recipeItems).values(resolved.map((l) => ({ recipeVersionId: v.id, productId: l.productId, subRecipeId: l.subRecipeId, quantity: String(l.quantity), wastePercent: String(l.wastePercent) })));
    book.set(r.id, { recipeId: r.id, yieldQuantity: opts.yield ?? 1, lines: resolved });
    recipeIdsByName.set(name, r.id);
    return { recipe: r, version: v };
  }
  const recipeIdsByName = new Map<string, string>();
  for (const sub of SUBS) await createRecipe(sub.name, sub.lines, { yield: sub.yield, sub: true });

  const menu: { id: string; price: number; mean: number; recipeId: string; versionId: string }[] = [];
  for (const m of MENU) {
    const [mi] = await db.insert(s.menuItems).values({ organizationId: org.id, name: m.name, menuCategory: m.cat, sellingPrice: String(m.price) }).returning();
    const { recipe, version } = await createRecipe(m.name, m.lines, { menuItemId: mi.id, prep: m.prep });
    menu.push({ id: mi.id, price: m.price, mean: m.mean, recipeId: recipe.id, versionId: version.id });
  }

  await db.insert(s.posIntegrations).values({ organizationId: org.id, restaurantId: resto.id, provider: "MANUAL", status: "NOT_CONFIGURED" });

  // ── Simulation ──────────────────────────────────────────────
  const DAYS = 30;
  const base: Omit<MovementInput, "productId" | "type" | "quantity" | "locationId"> = { organizationId: org.id, restaurantId: resto.id };
  const stock = new Map<string, number>();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - DAYS);

  // Opening balances
  const opening: MovementInput[] = prodRows.map((p) => {
    const d = pdef.get(p.id)!;
    const q = Math.round(d.max * 0.8);
    stock.set(p.id, q);
    return { ...base, productId: p.id, locationId: locs[d.loc].id, type: "OPENING_BALANCE", quantity: q, unitCost: purchasePriceToStockCost(d.price, d.factor), occurredAt: new Date(start.getTime() + 6 * 3600e3), reference: "Stock d'ouverture", userId: owner.id, sourceType: "OPENING" };
  });
  await postMovements(db, opening);

  const noRestockLastDays = new Set([pid.get("eggs")!, pid.get("salmon")!, pid.get("avocado")!, pid.get("mint")!, pid.get("amlou")!]);
  let bl = 1000;

  for (let d = 1; d <= DAYS; d++) {
    const day = new Date(start);
    day.setDate(start.getDate() + d);
    const isToday = d === DAYS;
    const dow = day.getDay();
    const weekend = dow === 0 || dow === 6;
    const end = isToday ? now : new Date(day.getTime() + 23 * 3600e3);
    const dayFraction = isToday ? Math.max(0.05, Math.min(1, (now.getHours() + now.getMinutes() / 60 - 7) / 15)) : 1;
    const moves: MovementInput[] = [];

    // Deliveries at 08:00 on supplier delivery days
    const deliveryAt = new Date(day.getTime() + 8 * 3600e3);
    if (deliveryAt <= end) {
      for (const p of prodRows) {
        const def = pdef.get(p.id)!;
        if (def.track === "REUSABLE_ASSET") continue;
        if (!SUPPLIERS[def.supplier].days.includes(dow)) continue;
        if (d > DAYS - 3 && noRestockLastDays.has(p.id)) continue;
        const cur = stock.get(p.id)!;
        if (cur > def.min * 1.6) continue;
        const packs = Math.max(1, Math.floor((def.max - cur) / def.factor));
        const priced = def.price * between(0.96, 1.06);
        moves.push({ ...base, productId: p.id, locationId: locs[def.loc].id, type: "PURCHASE_RECEIPT", quantity: packs * def.factor, unitCost: purchasePriceToStockCost(priced, def.factor), occurredAt: deliveryAt, reference: `BL-${bl}`, userId: staff[0].id, sourceType: "GOODS_RECEIPT", notes: `${packs} × ${def.buy} — ${SUPPLIERS[def.supplier].name}` });
        stock.set(p.id, cur + packs * def.factor);
      }
      bl++;
    }

    // Sales: tickets of 2–7 items between 07:30 and 22:30
    const counts = menu.map((m) => Math.max(0, Math.round(m.mean * (weekend ? 1.25 : 1) * between(0.75, 1.25) * dayFraction)));
    const pool: number[] = counts.flatMap((c, i) => Array(c).fill(i));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const open = day.getTime() + 7.5 * 3600e3;
    const close = Math.min(day.getTime() + 22.5 * 3600e3, end.getTime());
    const saleRows: (typeof s.sales.$inferInsert)[] = [];
    const ticketLines: { idx: number; qty: number }[][] = [];
    while (pool.length) {
      const n = Math.min(pool.length, 2 + Math.floor(rand() * 6));
      const lines = new Map<number, number>();
      for (let k = 0; k < n; k++) { const ix = pool.pop()!; lines.set(ix, (lines.get(ix) ?? 0) + 1); }
      const arr = [...lines].map(([idx, qty]) => ({ idx, qty }));
      ticketLines.push(arr);
      saleRows.push({ organizationId: org.id, restaurantId: resto.id, source: "MANUAL", status: "COMPLETED", total: String(arr.reduce((t, l) => t + l.qty * menu[l.idx].price, 0)), soldAt: new Date(open + rand() * Math.max(0, close - open)) });
    }
    if (saleRows.length) {
      const inserted = await db.insert(s.sales).values(saleRows).returning({ id: s.sales.id });
      const items = inserted.flatMap((sale, t) => ticketLines[t].map((l) => ({ saleId: sale.id, menuItemId: menu[l.idx].id, recipeVersionId: menu[l.idx].versionId, quantity: String(l.qty), unitPrice: String(menu[l.idx].price) })));
      await db.insert(s.saleItems).values(items);
    }

    // Consumption from recipes, posted once per day (daily sales batch)
    const consumption = new Map<string, number>();
    counts.forEach((c, i) => { if (c > 0) expandRecipe(book, menu[i].recipeId, c, consumption); });
    const consumedAt = new Date(Math.max(open, close - 60e3));
    for (const [productId, q] of consumption) {
      const qq = Math.round(q * 100) / 100;
      if (qq <= 0) continue;
      moves.push({ ...base, productId, locationId: locs[pdef.get(productId)!.loc].id, type: "SALES_CONSUMPTION", quantity: -qq, occurredAt: consumedAt, reference: `Ventes du ${day.toLocaleDateString("fr-FR")}`, sourceType: "SALES_DAY" });
      stock.set(productId, stock.get(productId)! - qq);
    }

    // Manual consumption (cleaning)
    const det = pid.get("detergent")!;
    if (!isToday || now.getHours() >= 12) {
      moves.push({ ...base, productId: det, locationId: locs[0].id, type: "MANUAL_CONSUMPTION", quantity: -250, occurredAt: new Date(day.getTime() + 15 * 3600e3), reference: "Nettoyage quotidien", userId: staff[0].id, sourceType: "MANUAL" });
      stock.set(det, stock.get(det)! - 250);
    }

    // Waste & breakage
    const wastes: { key: string; q: number; reason: (typeof s.wasteReason.enumValues)[number]; type: "WASTE" | "BREAKAGE"; note: string }[] = [];
    if (rand() < 0.5) wastes.push({ key: "croissant", q: 1 + Math.floor(rand() * 4), reason: "OVERPRODUCTION", type: "WASTE", note: "Invendus de fin de journée" });
    if (rand() < 0.3) wastes.push({ key: "orange", q: Math.round(between(500, 2000)), reason: "SPOILED", type: "WASTE", note: "Oranges abîmées" });
    if (rand() < 0.15) wastes.push({ key: "milk", q: 1000, reason: "EXPIRED", type: "WASTE", note: "Brique périmée" });
    if (rand() < 0.2) wastes.push({ key: "avocado", q: Math.round(between(200, 600)), reason: "SPOILED", type: "WASTE", note: "Avocats trop mûrs" });
    if (rand() < 0.08) wastes.push({ key: "plate", q: 1, reason: "BROKEN", type: "BREAKAGE", note: "Assiette cassée" });
    if (rand() < 0.25) wastes.push({ key: "mint", q: Math.round(between(100, 300)), reason: "SPOILED", type: "WASTE", note: "Menthe flétrie" });
    if (rand() < 0.12) wastes.push({ key: "ceramic", q: 1, reason: "BROKEN", type: "BREAKAGE", note: "Tasse cassée au service" });
    if (rand() < 0.1) wastes.push({ key: "glass", q: 1 + Math.floor(rand() * 2), reason: "BROKEN", type: "BREAKAGE", note: "Verre cassé" });
    const wasteAt = new Date(Math.min(day.getTime() + 21 * 3600e3, end.getTime() - 120e3));
    for (const w of wastes) {
      if (wasteAt.getTime() < day.getTime() + 8 * 3600e3) break;
      const productId = pid.get(w.key)!;
      if (stock.get(productId)! < w.q) continue;
      const def = pdef.get(productId)!;
      const [wr] = await db.insert(s.wasteRecords).values({ organizationId: org.id, restaurantId: resto.id, productId, locationId: locs[def.loc].id, quantity: String(w.q), reason: w.reason, estimatedLoss: String(Math.round(w.q * purchasePriceToStockCost(def.price, def.factor) * 100) / 100), responsibleUserId: staff[1].id, occurredAt: wasteAt, notes: w.note }).returning();
      moves.push({ ...base, productId, locationId: locs[def.loc].id, type: w.type, quantity: -w.q, occurredAt: wasteAt, reference: w.note, userId: staff[1].id, sourceType: "WASTE", sourceId: wr.id });
      stock.set(productId, stock.get(productId)! - w.q);
    }

    moves.sort((a, b) => a.occurredAt!.getTime() - b.occurredAt!.getTime());
    if (moves.length) await postMovements(db, moves);
  }

  // Stock loop demo: the short daily count list, dated fresh products, one preparation kept in stock.
  const quick = ["coffee", "cheese", "khlii", "salmon", "chicken", "mince", "olive", "amlou", "honey", "butter"].map((k) => pid.get(k)).filter((v): v is string => !!v);
  await db.update(s.products).set({ quickCount: true }).where(inArray(s.products.id, quick));
  for (const [key, days, ago] of [["milk", 5, 2], ["yogurt", 2, 4], ["salmon", 1, 2], ["chicken", 0, 3], ["cheese", 9, 5]] as const) {
    const id = pid.get(key);
    if (!id) continue;
    await db.insert(s.stockLots).values({
      organizationId: org.id, productId: id, quantity: String(pdef.get(id)!.max), expiryDate: iso(new Date(now.getTime() + days * 864e5)),
      receivedAt: new Date(now.getTime() - ago * 864e5), sourceType: "GOODS_RECEIPT",
    });
  }

  await seedFinance(db, { org: org.id, resto: resto.id, owner: owner.id, supplierHoreca: sups[6].id }, now, rand);

  return { organizationId: org.id };
}

/* ── Charges & salaires (demo) ─────────────────────────────── */

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const EXPENSE_CATEGORIES: [string, string, "FIXED" | "VARIABLE"][] = [
  ["RENT", "Loyer", "FIXED"],
  ["ELECTRICITY", "Électricité", "VARIABLE"],
  ["WATER", "Eau", "VARIABLE"],
  ["GAS", "Gaz (bouteilles)", "VARIABLE"],
  ["TELECOM", "Internet & téléphone", "FIXED"],
  ["SOFTWARE", "Logiciels & abonnements", "FIXED"],
  ["MAINTENANCE", "Entretien & réparations", "VARIABLE"],
  ["TRANSPORT", "Transport & livraison", "VARIABLE"],
  ["SMALL", "Petites dépenses", "VARIABLE"],
  ["MARKETING", "Marketing", "VARIABLE"],
  ["BANK", "Frais bancaires", "FIXED"],
  ["TAXES", "Impôts & taxes", "FIXED"],
  ["OTHER", "Autres charges", "VARIABLE"],
];

async function seedFinance(
  db: Database,
  ids: { org: string; resto: string; owner: string; supplierHoreca: string },
  now: Date,
  rand: () => number,
) {
  const cats = await db.insert(s.expenseCategories).values(EXPENSE_CATEGORIES.map(([key, name, kind], i) => ({ organizationId: ids.org, key, name, kind, sortOrder: i }))).returning();
  const cat = (k: string) => cats.find((c) => c.key === k)!.id;
  const firstPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  const recurring = await db.insert(s.recurringExpenses).values([
    { organizationId: ids.org, restaurantId: ids.resto, categoryId: cat("RENT"), label: "Loyer du local", amount: "15000", frequency: "MONTHLY", dayOfMonth: 1, startDate: "2025-01-01" },
    { organizationId: ids.org, restaurantId: ids.resto, categoryId: cat("TELECOM"), label: "Fibre + ligne fixe", amount: "450", frequency: "MONTHLY", dayOfMonth: 5, startDate: "2025-01-01" },
    { organizationId: ids.org, restaurantId: ids.resto, categoryId: cat("SOFTWARE"), label: "Abonnement logiciel de caisse", amount: "300", frequency: "MONTHLY", dayOfMonth: 10, startDate: "2025-01-01" },
    { organizationId: ids.org, restaurantId: ids.resto, categoryId: cat("BANK"), label: "Frais TPE & tenue de compte", amount: "250", frequency: "MONTHLY", dayOfMonth: 28, startDate: "2025-01-01" },
  ]).returning();

  const rows: (typeof s.expenses.$inferInsert)[] = [];
  const base = { organizationId: ids.org, restaurantId: ids.resto, createdBy: ids.owner };
  for (let d = new Date(firstPrev); d <= now; d.setDate(d.getDate() + 1)) {
    const day = iso(d);
    const dom = d.getDate();
    // Recurring monthly charges on their day
    for (const r of recurring) {
      if (r.dayOfMonth === dom) rows.push({ ...base, categoryId: r.categoryId, label: r.label, amount: r.amount, expenseDate: day, frequency: "MONTHLY", paymentMethod: "TRANSFER", recurringExpenseId: r.id });
    }
    // Utility bills (monthly, variable amount)
    if (dom === 12) rows.push({ ...base, categoryId: cat("ELECTRICITY"), label: "Facture électricité", amount: String(Math.round(2400 + rand() * 900)), expenseDate: day, frequency: "MONTHLY", paymentMethod: "TRANSFER" });
    if (dom === 15) rows.push({ ...base, categoryId: cat("WATER"), label: "Facture eau", amount: String(Math.round(480 + rand() * 250)), expenseDate: day, frequency: "MONTHLY", paymentMethod: "TRANSFER" });
    // Daily charges
    if (dom % 3 === 0) rows.push({ ...base, categoryId: cat("GAS"), label: "2 bouteilles de gaz", amount: "100", expenseDate: day, frequency: "ONE_OFF", paymentMethod: "CASH" });
    rows.push({ ...base, categoryId: cat("SMALL"), label: ["Glaçons", "Pain d'appoint", "Course taxi marché", "Sacs poubelle", "Piles & ampoules"][Math.floor(rand() * 5)], amount: String(Math.round(30 + rand() * 120)), expenseDate: day, frequency: "ONE_OFF", paymentMethod: "CASH" });
    if (rand() < 0.15) rows.push({ ...base, categoryId: cat("TRANSPORT"), label: "Livraison triporteur", amount: String(Math.round(50 + rand() * 100)), expenseDate: day, frequency: "ONE_OFF", paymentMethod: "CASH" });
    if (rand() < 0.06) rows.push({ ...base, categoryId: cat("MAINTENANCE"), label: "Réparation machine à café", amount: String(Math.round(400 + rand() * 800)), expenseDate: day, frequency: "ONE_OFF", paymentMethod: "CASH", supplierId: ids.supplierHoreca });
  }
  if (rows.length) await db.insert(s.expenses).values(rows);

  // Staff
  const staff = await db.insert(s.employees).values([
    { organizationId: ids.org, restaurantId: ids.resto, fullName: "Hind Ouali", position: "Caissière", contractType: "CDI", payType: "MONTHLY", baseSalary: "3800", hireDate: "2024-03-01", cnssNumber: "DEMO-1001", isDeclared: true },
    { organizationId: ids.org, restaurantId: ids.resto, fullName: "Youssef Alami", position: "Serveur", contractType: "CDI", payType: "MONTHLY", baseSalary: "3200", hireDate: "2024-05-15", cnssNumber: "DEMO-1002", isDeclared: true },
    { organizationId: ids.org, restaurantId: ids.resto, fullName: "Mehdi Saber", position: "Serveur", contractType: "CDD", payType: "MONTHLY", baseSalary: "3200", hireDate: "2025-09-01" },
    { organizationId: ids.org, restaurantId: ids.resto, fullName: "Khadija Naciri", position: "Cuisinière", contractType: "CDI", payType: "MONTHLY", baseSalary: "4200", hireDate: "2023-11-01", cnssNumber: "DEMO-1003", isDeclared: true },
    { organizationId: ids.org, restaurantId: ids.resto, fullName: "Fatima Rami", position: "Préparation msemen & harcha", contractType: "CDI", payType: "MONTHLY", baseSalary: "3000", hireDate: "2024-01-10", cnssNumber: "DEMO-1004", isDeclared: true },
    { organizationId: ids.org, restaurantId: ids.resto, fullName: "Ali Bouzid", position: "Plonge (extra)", contractType: "EXTRA", payType: "DAILY", baseSalary: "120", hireDate: "2025-06-01" },
  ]).returning();

  // Extra: worked days (weekends + random)
  const extra = staff[5];
  const days: (typeof s.employeeWorkdays.$inferInsert)[] = [];
  for (let d = new Date(firstPrev); d <= now; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0 || d.getDay() === 6 || rand() < 0.3) days.push({ employeeId: extra.id, workDate: iso(d), amount: extra.baseSalary });
  }
  await db.insert(s.employeeWorkdays).values(days);

  // Previous month payslips: paid
  const period = iso(firstPrev);
  const paidOn = iso(new Date(now.getFullYear(), now.getMonth(), 1));
  const prevExtraDays = days.filter((w) => w.workDate! < iso(new Date(now.getFullYear(), now.getMonth(), 1))).length;
  await db.insert(s.salaryPayments).values(staff.map((e) => {
    const gross = e.payType === "DAILY" ? Number(e.baseSalary) * prevExtraDays : Number(e.baseSalary);
    return { organizationId: ids.org, employeeId: e.id, periodMonth: period, baseAmount: String(gross), netPaid: String(gross), status: "PAID" as const, paidAt: paidOn, paymentMethod: e.payType === "DAILY" ? ("CASH" as const) : ("TRANSFER" as const) };
  }));

  // Current month advances (not yet settled)
  await db.insert(s.salaryAdvances).values([
    { organizationId: ids.org, employeeId: staff[1].id, amount: "500", advanceDate: iso(new Date(now.getFullYear(), now.getMonth(), 8)), notes: "Avance demandée" },
    { organizationId: ids.org, employeeId: staff[4].id, amount: "300", advanceDate: iso(new Date(now.getFullYear(), now.getMonth(), 12)) },
  ]);
}

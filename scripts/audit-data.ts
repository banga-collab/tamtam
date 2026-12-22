/**
 * Read-only consistency check of the data. Changes nothing.
 * npx tsx scripts/audit-data.ts   (local database; stop the dev server first)
 */
import { sql } from "drizzle-orm";
import { getDb } from "../src/db/client";

type Check = { name: string; query: ReturnType<typeof sql> };

const checks: Check[] = [
  {
    name: "Stock d'un lieu différent de la somme de ses mouvements",
    query: sql`SELECT COALESCE(b.product_id, m.product_id) AS product, COALESCE(b.quantity, 0) AS balance, COALESCE(m.q, 0) AS ledger
      FROM stock_balances b
      FULL JOIN (SELECT product_id, location_id, SUM(quantity) AS q FROM stock_movements GROUP BY 1, 2) m
        ON m.product_id = b.product_id AND m.location_id = b.location_id
      WHERE ABS(COALESCE(b.quantity, 0) - COALESCE(m.q, 0)) > 0.001`,
  },
  {
    name: "Lieu en dessous de zéro alors qu'un autre lieu a du stock",
    query: sql`SELECT b.product_id, b.quantity FROM stock_balances b
      WHERE b.quantity < -0.001 AND EXISTS (SELECT 1 FROM stock_balances o WHERE o.product_id = b.product_id AND o.location_id <> b.location_id AND o.quantity > 0.001)`,
  },
  {
    name: "Produit actif sans lieu principal",
    query: sql`SELECT id, name FROM products WHERE default_location_id IS NULL AND is_active`,
  },
  {
    name: "Transfert qui change le stock total (entrée ≠ sortie)",
    query: sql`SELECT product_id, occurred_at, SUM(quantity) AS net FROM stock_movements
      WHERE type = 'STOCK_TRANSFER' GROUP BY 1, 2 HAVING ABS(SUM(quantity)) > 0.001`,
  },
  {
    name: "Ticket dont le total ne correspond pas à ses lignes (écart > 0,05 MAD)",
    query: sql`SELECT s.id, s.total, SUM(i.quantity * i.unit_price) AS lines
      FROM sales s JOIN sale_items i ON i.sale_id = s.id
      GROUP BY s.id HAVING ABS(s.total - SUM(i.quantity * i.unit_price)) > 0.05`,
  },
  {
    name: "Vente encaissée sans sortie de stock alors que ses plats ont une recette",
    query: sql`SELECT s.id, s.total FROM sales s
      WHERE s.status = 'COMPLETED'
        AND EXISTS (SELECT 1 FROM sale_items i JOIN recipes r ON r.menu_item_id = i.menu_item_id
                    JOIN recipe_items ri ON ri.recipe_version_id = r.current_version_id WHERE i.sale_id = s.id)
        AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.source_id = s.id)
        -- Demo history: stock taken out once per day ("Ventes du …"), not per ticket.
        AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.source_type = 'SALES_DAY' AND m.occurred_at::date = s.created_at::date)`,
  },
  {
    name: "Vente annulée dont le stock n'est pas revenu à zéro",
    query: sql`SELECT s.id, m.product_id, SUM(m.quantity) AS net FROM sales s
      JOIN stock_movements m ON m.source_id = s.id
      WHERE s.status <> 'COMPLETED'
      GROUP BY s.id, m.product_id HAVING ABS(SUM(m.quantity)) > 0.0001`,
  },
  {
    name: "Mouvement dont la valeur ≠ quantité × coût (écart > 0,05 MAD)",
    query: sql`SELECT id, quantity, unit_cost, total_cost FROM stock_movements
      WHERE ABS(total_cost - quantity * unit_cost) > 0.05`,
  },
  {
    name: "Mouvement annulé deux fois",
    query: sql`SELECT reverses_movement_id, COUNT(*) FROM stock_movements
      WHERE reverses_movement_id IS NOT NULL GROUP BY reverses_movement_id HAVING COUNT(*) > 1`,
  },
  {
    name: "Produit en stock négatif",
    query: sql`SELECT p.name, SUM(m.quantity) AS qty FROM products p JOIN stock_movements m ON m.product_id = p.id
      GROUP BY p.id, p.name HAVING SUM(m.quantity) < -0.0001`,
  },
  {
    name: "Coût moyen négatif",
    query: sql`SELECT name, avg_cost FROM products WHERE avg_cost < 0`,
  },
  {
    name: "Commande tablette payée sans ticket",
    query: sql`SELECT o.id, o.number FROM customer_orders o
      LEFT JOIN sales s ON s.id = o.sale_id WHERE o.status = 'PAID' AND s.id IS NULL`,
  },
  {
    name: "Commande tablette dont le total ≠ ses lignes",
    query: sql`SELECT o.id, o.total, SUM((l->>'quantity')::numeric * (l->>'unitPrice')::numeric) AS lines
      FROM customer_orders o, jsonb_array_elements(o.lines) l
      GROUP BY o.id, o.total HAVING ABS(o.total - SUM((l->>'quantity')::numeric * (l->>'unitPrice')::numeric)) > 0.05`,
  },
  {
    name: "Deux tickets de caisse avec le même numéro le même jour",
    query: sql`SELECT ticket_number, (created_at AT TIME ZONE 'Africa/Casablanca')::date AS day, COUNT(*) FROM sales
      WHERE ticket_number IS NOT NULL GROUP BY 1, 2 HAVING COUNT(*) > 1`,
  },
  {
    name: "Remise plus grande que le ticket",
    query: sql`SELECT id, total, discount_amount FROM sales WHERE discount_amount < 0 OR total < 0`,
  },
  {
    name: "Code-barres qui ajoute 0 ou moins",
    query: sql`SELECT code, units_per_scan FROM product_barcodes WHERE units_per_scan <= 0`,
  },
];

(async () => {
  const db = getDb();
  let problems = 0;
  for (const c of checks) {
    try {
      const res = await db.execute(c.query);
      const rows = (res as unknown as { rows: unknown[] }).rows ?? (res as unknown as unknown[]);
      if (rows.length) { problems++; console.log(`✗ ${c.name} : ${rows.length}`); console.log(JSON.stringify(rows.slice(0, 3))); }
      else console.log(`✓ ${c.name}`);
    } catch (e) {
      problems++;
      console.log(`? ${c.name} : la vérification n'a pas pu tourner — ${(e as Error).message.split("\n")[0]}`);
    }
  }
  console.log(problems ? `\n${problems} point(s) à regarder` : "\nAucune incohérence");
  process.exit(0);
})();

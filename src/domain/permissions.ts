/**
 * Access rules. A role holds a list of module keys ("*" = everything).
 * Pages and server actions both check them: hiding a menu entry is not security.
 */
export const MODULES = [
  { key: "stock", label: "Stock, inventaires, pertes" },
  { key: "purchases", label: "Fournisseurs et achats" },
  { key: "recipes", label: "Recettes et menu" },
  { key: "sales", label: "Caisse et ventes" },
  { key: "finance", label: "Charges" },
  { key: "payroll", label: "Salaires" },
  { key: "reports", label: "Tableau de bord et rapports" },
  { key: "direction", label: "Direction (chiffres du patron)" },
  { key: "team", label: "Équipe et accès" },
  { key: "settings", label: "Paramètres" },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];

export function can(permissions: string[], key: ModuleKey): boolean {
  return permissions.includes("*") || permissions.includes(key);
}

/** Which module a page belongs to. Longest prefix wins. */
const ROUTES: [string, ModuleKey][] = [
  ["/produits", "stock"], ["/mouvements", "stock"], ["/inventaires", "stock"], ["/pertes", "stock"], ["/materiel", "stock"],
  ["/comptage", "stock"], ["/ecarts", "stock"], ["/preparations", "stock"],
  ["/achat-rapide", "purchases"], ["/prix", "purchases"],
  ["/fournisseurs", "purchases"], ["/commandes", "purchases"],
  ["/recettes", "recipes"],
  ["/ventes", "sales"], ["/caisse", "sales"], ["/scanner", "stock"],
  ["/charges", "finance"],
  ["/salaires", "payroll"],
  ["/rapports", "reports"], ["/direction", "direction"], ["/deplacer", "stock"], ["/etiquettes", "stock"],
  ["/equipe", "team"],
  ["/parametres", "settings"],
];

export function moduleForPath(pathname: string): ModuleKey | null {
  if (pathname === "/") return "reports";
  return ROUTES.find(([p]) => pathname === p || pathname.startsWith(p + "/"))?.[1] ?? null;
}

/**
 * The profiles of the restaurant, by role key. `modules` is what a new restaurant starts with;
 * the owner can then tick or untick each access in « Équipe et accès ».
 */
export const PROFILES = [
  { key: "OWNER", label: "CEO · Direction", who: "Le patron", sees: "Tout : les chiffres, les salaires, l'équipe et les réglages.", modules: ["*"] },
  { key: "MANAGER", label: "Manager", who: "Le responsable du restaurant", sees: "Caisse, stock, fournisseurs, recettes, charges et rapports. Pas les salaires ni les réglages.", modules: ["stock", "purchases", "recipes", "sales", "finance", "reports"] },
  { key: "STOCK_MANAGER", label: "Économat", who: "Le responsable du magasin", sees: "Stock, scanner, déplacements, inventaires, pertes, commandes et fournisseurs. Pas la caisse ni l'argent.", modules: ["stock", "purchases"] },
  { key: "CASHIER", label: "Caisse", who: "Le caissier, les serveurs", sees: "La caisse, les tickets, la clôture et les ventes. Rien d'autre.", modules: ["sales"] },
  { key: "KITCHEN", label: "Cuisine", who: "Le chef et la cuisine", sees: "Recettes, préparations et stock. Pas la caisse ni l'argent.", modules: ["stock", "recipes"] },
  { key: "ACCOUNTANT", label: "Comptable", who: "La comptabilité", sees: "Charges, salaires et rapports. Pas le stock ni la caisse.", modules: ["finance", "payroll", "reports"] },
] as const;

/** The name shown for a role: the profile's name when it is one of ours, otherwise the name stored with the role. */
export function roleLabel(role: { key: string; name: string } | null | undefined): string {
  if (!role) return "";
  return PROFILES.find((p) => p.key === role.key)?.label ?? role.name;
}

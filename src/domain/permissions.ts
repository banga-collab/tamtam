/**
 * Access rules. A role holds a list of module keys ("*" = everything).
 * Pages and server actions both check them: hiding a menu entry is not security.
 */
export const MODULES = [
  { key: "stock", label: "Stock, inventaires, pertes" },
  { key: "purchases", label: "Fournisseurs et achats" },
  { key: "recipes", label: "Recettes et menu" },
  { key: "sales", label: "Ventes" },
  { key: "finance", label: "Charges" },
  { key: "payroll", label: "Salaires" },
  { key: "reports", label: "Tableau de bord et rapports" },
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
  ["/comptage", "stock"], ["/ecarts", "stock"], ["/preparations", "stock"], ["/a-utiliser", "stock"],
  ["/achat-rapide", "purchases"], ["/prix", "purchases"],
  ["/fournisseurs", "purchases"], ["/commandes", "purchases"],
  ["/recettes", "recipes"],
  ["/ventes", "sales"], ["/caisse", "sales"], ["/scanner", "stock"],
  ["/charges", "finance"],
  ["/salaires", "payroll"],
  ["/rapports", "reports"],
  ["/equipe", "team"],
  ["/parametres", "settings"],
];

export function moduleForPath(pathname: string): ModuleKey | null {
  if (pathname === "/") return "reports";
  return ROUTES.find(([p]) => pathname === p || pathname.startsWith(p + "/"))?.[1] ?? null;
}

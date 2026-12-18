import {
  ArrowLeftRight, BarChart3, Calculator, CalendarClock, ChefHat, ListChecks, Scale, ShoppingBasket, TrendingUp, BookOpen, Boxes, ClipboardCheck, Coffee, LayoutDashboard, ScanBarcode, TabletSmartphone, type LucideIcon,
  Receipt, Settings, ShoppingBag, ShoppingCart, Trash2, Truck, UserCog, Users,
} from "lucide-react";
import type { ModuleKey } from "@/domain/permissions";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  module: ModuleKey;
}

/**
 * The first group is what staff use every day and is always open.
 * The others are folded: they open by touch, or by themselves when one of their pages is shown.
 */
export const NAV: { section: string; folded?: boolean; items: NavItem[] }[] = [
  {
    section: "Chaque jour",
    items: [
      { label: "Accueil", href: "/", icon: LayoutDashboard, module: "reports" },
      { label: "Caisse", href: "/caisse", icon: Calculator, module: "sales" },
      { label: "Scanner", href: "/scanner", icon: ScanBarcode, module: "stock" },
      { label: "Stock", href: "/produits", icon: Boxes, module: "stock" },
      { label: "Achat rapide", href: "/achat-rapide", icon: ShoppingBasket, module: "purchases" },
      { label: "Comptage rapide", href: "/comptage", icon: ListChecks, module: "stock" },
    ],
  },
  {
    section: "Ventes et cuisine",
    folded: true,
    items: [
      { label: "Ventes", href: "/ventes", icon: ShoppingBag, module: "sales" },
      { label: "Menu client (tablette)", href: "/commande", icon: TabletSmartphone, module: "sales" },
      { label: "Recettes et menu", href: "/recettes", icon: BookOpen, module: "recipes" },
      { label: "Préparations", href: "/preparations", icon: ChefHat, module: "stock" },
    ],
  },
  {
    section: "Contrôle du stock",
    folded: true,
    items: [
      { label: "Écarts", href: "/ecarts", icon: Scale, module: "stock" },
      { label: "À utiliser en premier", href: "/a-utiliser", icon: CalendarClock, module: "stock" },
      { label: "Pertes", href: "/pertes", icon: Trash2, module: "stock" },
      { label: "Inventaires", href: "/inventaires", icon: ClipboardCheck, module: "stock" },
      { label: "Historique", href: "/mouvements", icon: ArrowLeftRight, module: "stock" },
      { label: "Matériel", href: "/materiel", icon: Coffee, module: "stock" },
    ],
  },
  {
    section: "Fournisseurs",
    folded: true,
    items: [
      { label: "Commandes", href: "/commandes", icon: ShoppingCart, module: "purchases" },
      { label: "Fournisseurs", href: "/fournisseurs", icon: Truck, module: "purchases" },
      { label: "Prix d'achat", href: "/prix", icon: TrendingUp, module: "purchases" },
    ],
  },
  {
    section: "Argent",
    folded: true,
    items: [
      { label: "Charges", href: "/charges", icon: Receipt, module: "finance" },
      { label: "Salaires", href: "/salaires", icon: Users, module: "payroll" },
      { label: "Rapports", href: "/rapports", icon: BarChart3, module: "reports" },
    ],
  },
  {
    section: "Réglages",
    folded: true,
    items: [
      { label: "Équipe et accès", href: "/equipe", icon: UserCog, module: "team" },
      { label: "Paramètres", href: "/parametres", icon: Settings, module: "settings" },
    ],
  },
];

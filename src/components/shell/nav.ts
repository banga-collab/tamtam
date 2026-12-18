import {
  ArrowLeftRight, BarChart3, Calculator, CalendarClock, ChefHat, ListChecks, Scale, ShoppingBasket, TrendingUp, BookOpen, Boxes, ClipboardCheck, Coffee, CreditCard, LayoutDashboard, type LucideIcon,
  Receipt, Settings, ShoppingBag, ShoppingCart, Trash2, Truck, UserCog, Users,
} from "lucide-react";
import type { ModuleKey } from "@/domain/permissions";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  module: ModuleKey;
}

export const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Pilotage",
    items: [
      { label: "Tableau de bord", href: "/", icon: LayoutDashboard, module: "reports" },
      { label: "Rapports", href: "/rapports", icon: BarChart3, module: "reports" },
    ],
  },
  {
    section: "Ventes",
    items: [
      { label: "Caisse", href: "/caisse", icon: Calculator, module: "sales" },
      { label: "Ventes", href: "/ventes", icon: ShoppingBag, module: "sales" },
      { label: "Recettes et menu", href: "/recettes", icon: BookOpen, module: "recipes" },
    ],
  },
  {
    section: "Stock",
    items: [
      { label: "Stock", href: "/produits", icon: Boxes, module: "stock" },
      { label: "Comptage rapide", href: "/comptage", icon: ListChecks, module: "stock" },
      { label: "Écarts", href: "/ecarts", icon: Scale, module: "stock" },
      { label: "Préparations", href: "/preparations", icon: ChefHat, module: "stock" },
      { label: "À utiliser en premier", href: "/a-utiliser", icon: CalendarClock, module: "stock" },
      { label: "Historique", href: "/mouvements", icon: ArrowLeftRight, module: "stock" },
      { label: "Inventaires", href: "/inventaires", icon: ClipboardCheck, module: "stock" },
      { label: "Pertes", href: "/pertes", icon: Trash2, module: "stock" },
      { label: "Matériel", href: "/materiel", icon: Coffee, module: "stock" },
    ],
  },
  {
    section: "Achats",
    items: [
      { label: "Achat rapide", href: "/achat-rapide", icon: ShoppingBasket, module: "purchases" },
      { label: "Fournisseurs", href: "/fournisseurs", icon: Truck, module: "purchases" },
      { label: "Commandes", href: "/commandes", icon: ShoppingCart, module: "purchases" },
      { label: "Prix d'achat", href: "/prix", icon: TrendingUp, module: "purchases" },
    ],
  },
  {
    section: "Argent",
    items: [
      { label: "Charges", href: "/charges", icon: Receipt, module: "finance" },
      { label: "Salaires", href: "/salaires", icon: Users, module: "payroll" },
    ],
  },
  {
    section: "Réglages",
    items: [
      { label: "Caisse Clyo", href: "/clyo", icon: CreditCard, module: "settings" },
      { label: "Équipe et accès", href: "/equipe", icon: UserCog, module: "team" },
      { label: "Paramètres", href: "/parametres", icon: Settings, module: "settings" },
    ],
  },
];

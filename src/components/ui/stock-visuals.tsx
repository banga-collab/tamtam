import { Apple, Armchair, Beef, Box, ChefHat, Cookie, Croissant, CupSoda, DoorOpen, Fish, Milk, Package, Refrigerator, Snowflake, SprayCan, Utensils, Warehouse, Wheat, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Recognised from the name, so a family or a department added later gets its picture too. */
const FAMILIES: [RegExp, LucideIcon, string][] = [
  [/boisson|jus|soda|\beau/, CupSoda, "bg-sky-soft text-sky"],
  [/poisson|mer\b/, Fish, "bg-sky-soft text-sky"],
  [/viande|volaille|charcut|boucher/, Beef, "bg-rose-soft text-rose"],
  [/fruit|legume|frais/, Apple, "bg-ok-soft text-ok"],
  [/lait|fromage|oeuf|œuf|cremer/, Milk, "bg-violet-soft text-violet"],
  [/surgel|congel|glace/, Snowflake, "bg-sky-soft text-sky"],
  [/pain|viennois|boulang/, Croissant, "bg-accent-soft text-accent"],
  [/emball|emporter|jetable/, Package, "bg-warn-soft text-warn"],
  [/entretien|nettoy|hygien|menage/, SprayCan, "bg-sky-soft text-sky"],
  [/vaisselle|materiel|ustens|couvert/, Utensils, "bg-fill text-ink-2"],
  [/prepar|maison/, ChefHat, "bg-accent-soft text-accent"],
  [/dessert|sucre|patiss/, Cookie, "bg-rose-soft text-rose"],
  [/matiere|epicer|sec|premiere/, Wheat, "bg-warn-soft text-warn"],
];
const PLACES: [RegExp, LucideIcon, string][] = [
  [/congel|surgel/, Snowflake, "bg-sky-soft text-sky"],
  [/froid|frigo|refrig/, Refrigerator, "bg-violet-soft text-violet"],
  [/cuisine|chaud|prepar/, ChefHat, "bg-accent-soft text-accent"],
  [/salle|bar|terrasse|comptoir/, Armchair, "bg-rose-soft text-rose"],
  [/reserve|econom|depot|magasin|stock|cave/, Warehouse, "bg-warn-soft text-warn"],
];
const find = (list: [RegExp, LucideIcon, string][], name: string, other: LucideIcon) => list.find(([r]) => r.test(fold(name))) ?? [null, other, "bg-fill text-ink-2"] as const;

function Bubble({ name, list, other, className }: { name: string; list: [RegExp, LucideIcon, string][]; other: LucideIcon; className?: string }) {
  const [, Icon, tone] = find(list, name, other);
  return <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-full [&>svg]:size-5", tone, className)}><Icon /></span>;
}
const FISH = /poisson|saumon|thon|sardine|crevette|calamar|merlan|sole|dorade|loup|poulpe|moule|fruits de mer/;
/** A family that mixes meat and fish: the article's own name decides. */
export function FamilyIcon({ name, article = "", className }: { name: string; article?: string; className?: string }) {
  const mixed = /viande/.test(fold(name)) && /poisson/.test(fold(name));
  return <Bubble name={mixed ? (FISH.test(fold(article)) ? "poisson" : "viande") : name} list={FAMILIES} other={Box} className={className} />;
}
export const PlaceIcon = ({ name, className }: { name: string; className?: string }) => <Bubble name={name} list={PLACES} other={DoorOpen} className={className} />;

/** How full the stock is, up to its maximum. The small mark is the minimum: below it, time to order. */
export function Level({ stock, min, max, className }: { stock: number; min: number; max: number | null; className?: string }) {
  const full = Math.max(max ?? 0, min * 3, 1e-9);
  if (!(min > 0) && !max) return null;
  const at = (v: number) => `${Math.min(100, Math.max(0, (v / full) * 100))}%`;
  return (
    <span aria-hidden className={cn("relative block h-2 w-full rounded-full bg-line-strong/50", className)}>
      <span className={cn("absolute inset-y-0 left-0 rounded-full", stock <= 0 ? "bg-bad" : stock <= min ? "bg-[#f59f00]" : "bg-ok")} style={{ width: stock > 0 ? `max(8px, ${at(stock)})` : "0" }} />
      {min > 0 && <span className="absolute -inset-y-0.5 w-0.5 rounded-full bg-ink/50" style={{ left: at(min) }} />}
    </span>
  );
}

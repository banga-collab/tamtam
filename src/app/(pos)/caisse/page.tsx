import { and, asc, eq } from "drizzle-orm";
import { menuItems } from "@/db/schema";
import { DISH_PHOTOS } from "@/lib/dish-photos";
import { getContext } from "@/server/context";
import { PosScreen } from "./pos-ui";

export const metadata = { title: "Caisse" };

export default async function PosPage() {
  const { db, org, resto } = await getContext("sales");
  const menu = await db.select().from(menuItems).where(and(eq(menuItems.organizationId, org.id), eq(menuItems.isActive, true))).orderBy(asc(menuItems.menuCategory), asc(menuItems.name));
  return <PosScreen restaurant={resto.name} items={menu.map((m) => ({ id: m.id, name: m.name, category: m.menuCategory, price: Number(m.sellingPrice), photo: m.photoAt ? `/photo/${m.id}?v=${m.photoAt.getTime()}` : DISH_PHOTOS[m.name] ?? null }))} />;
}

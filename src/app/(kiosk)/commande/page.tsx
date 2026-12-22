import { and, asc, eq } from "drizzle-orm";
import { menuItems } from "@/db/schema";
import { DISH_PHOTOS } from "@/lib/dish-photos";
import { kioskPlace } from "@/server/kiosk";
import { KioskMenu } from "./kiosk-ui";

export const metadata = { title: "Commander" };
export const dynamic = "force-dynamic";

export default async function KioskPage() {
  const place = await kioskPlace();
  const items = place
    ? await place.db.select().from(menuItems).where(and(eq(menuItems.organizationId, place.org.id), eq(menuItems.isActive, true))).orderBy(asc(menuItems.menuCategory), asc(menuItems.name))
    : [];
  return <KioskMenu items={items.map((m) => ({ id: m.id, name: m.name, category: m.menuCategory, price: Number(m.sellingPrice), description: m.description, photo: m.photoAt ? `/photo/${m.id}?v=${m.photoAt.getTime()}` : DISH_PHOTOS[m.name] ?? null }))} />;
}

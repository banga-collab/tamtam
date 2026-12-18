import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { menuItemPhotos } from "@/db/schema";

/** Public: the customer tablet shows dish photos without signing in. */
export async function GET(_: Request, ctx: RouteContext<"/photo/[id]">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [p] = await getDb().select().from(menuItemPhotos).where(eq(menuItemPhotos.menuItemId, id));
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(p.data, "base64"), {
    headers: {
      "Content-Type": p.mime,
      // The address carries ?v=<photo date>: a new photo gets a new address.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

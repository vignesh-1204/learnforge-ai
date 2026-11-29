import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { miniApps } from "@/db/schema";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const db = await getDb();

  const rows = await db
    .select({
      id: miniApps.id,
      title: miniApps.title,
      description: miniApps.description,
      htmlCode: miniApps.htmlCode,
      shareSlug: miniApps.shareSlug,
      createdAt: miniApps.createdAt,
    })
    .from(miniApps)
    .where(and(eq(miniApps.shareSlug, slug), eq(miniApps.isPublic, true)))
    .limit(1);

  if (rows.length === 0) {
    return NextResponse.json({ error: "Shared mini-app not found or private" }, { status: 404 });
  }
  return NextResponse.json({ app: rows[0] });
}

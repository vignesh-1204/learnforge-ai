import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { documentPages, documents, extractedFigures } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { getObjectBuffer } from "@/lib/storage";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const docRows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.userId, auth.user.id)))
    .limit(1);

  if (docRows.length === 0) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  const doc = docRows[0];

  const download = request.nextUrl.searchParams.get("download") === "true";
  const figureId = request.nextUrl.searchParams.get("figureId");

  if (figureId) {
    const figRows = await db
      .select()
      .from(extractedFigures)
      .where(and(eq(extractedFigures.id, figureId), eq(extractedFigures.documentId, doc.id)))
      .limit(1);
    const fig = figRows[0];
    if (!fig || !fig.storageKey) {
      return NextResponse.json({ error: "Figure binary not available" }, { status: 404 });
    }
    const buf = await getObjectBuffer(fig.storageKey);
    if (!buf) return NextResponse.json({ error: "Figure object missing" }, { status: 404 });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": fig.mimeType || "image/png",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  }

  if (download) {
    const buf = await getObjectBuffer(doc.storageKey);
    if (!buf) return NextResponse.json({ error: "Stored file missing" }, { status: 404 });
    const safeName = doc.title.replace(/["\\\r\n]/g, "_");
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": doc.mimeType || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  }

  const pageOffset = Math.max(
    1,
    Number.parseInt(request.nextUrl.searchParams.get("page") ?? "1", 10)
  );
  const pageLimit = Math.min(
    100,
    Math.max(1, Number.parseInt(request.nextUrl.searchParams.get("limit") ?? "30", 10))
  );

  const [pages, figures] = await Promise.all([
    db
      .select()
      .from(documentPages)
      .where(eq(documentPages.documentId, doc.id))
      .orderBy(asc(documentPages.pageNumber))
      .offset(pageOffset - 1)
      .limit(pageLimit),
    db
      .select()
      .from(extractedFigures)
      .where(eq(extractedFigures.documentId, doc.id))
      .orderBy(asc(extractedFigures.pageNumber)),
  ]);

  return NextResponse.json({ document: doc, pages, figures });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const updated = await db
    .update(documents)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(documents.id, id), eq(documents.userId, auth.user.id)))
    .returning({ id: documents.id });

  if (updated.length === 0) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

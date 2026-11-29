import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { courses, folders } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const createFolderSchema = z.object({
  name: z.string().min(1).max(100),
  courseId: z.string().optional().nullable(),
  parentFolderId: z.string().optional().nullable(),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const list = await db
    .select()
    .from(folders)
    .where(and(eq(folders.userId, auth.user.id), isNull(folders.deletedAt)));
  return NextResponse.json({ folders: list });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createFolderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid folder payload" }, { status: 400 });
  }

  const db = await getDb();
  if (parsed.data.courseId) {
    const ownCourse = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.id, parsed.data.courseId), eq(courses.userId, auth.user.id)))
      .limit(1);
    if (ownCourse.length === 0) {
      return NextResponse.json({ error: "Course not found" }, { status: 404 });
    }
  }

  const id = crypto.randomUUID();
  await db.insert(folders).values({
    id,
    userId: auth.user.id,
    courseId: parsed.data.courseId ?? null,
    parentFolderId: parsed.data.parentFolderId ?? null,
    name: parsed.data.name.trim(),
  });

  const [created] = await db.select().from(folders).where(eq(folders.id, id));
  return NextResponse.json({ folder: created }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Folder id required" }, { status: 400 });

  const db = await getDb();
  const deleted = await db
    .update(folders)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(folders.id, id), eq(folders.userId, auth.user.id)))
    .returning({ id: folders.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Folder not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

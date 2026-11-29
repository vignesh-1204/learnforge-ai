import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { courses } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const createCourseSchema = z.object({
  title: z.string().min(1).max(120),
  code: z.string().max(32).optional(),
  term: z.string().max(40).optional(),
  colorToken: z.enum(["indigo", "emerald", "amber", "rose", "sky"]).optional(),
});

const patchCourseSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(120).optional(),
  code: z.string().max(32).optional(),
  term: z.string().max(40).optional(),
  isFavorite: z.boolean().optional(),
  restore: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const list = await db
    .select()
    .from(courses)
    .where(and(eq(courses.userId, auth.user.id), isNull(courses.deletedAt)));
  return NextResponse.json({ courses: list });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createCourseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid course payload" }, { status: 400 });
  }

  const db = await getDb();
  const id = crypto.randomUUID();
  await db.insert(courses).values({
    id,
    workspaceId: auth.user.workspaceId,
    userId: auth.user.id,
    title: parsed.data.title.trim(),
    code: parsed.data.code?.trim() ?? "",
    term: parsed.data.term?.trim() ?? "",
    colorToken: parsed.data.colorToken ?? "indigo",
  });

  const [created] = await db.select().from(courses).where(eq(courses.id, id));
  return NextResponse.json({ course: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = patchCourseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid course update payload" }, { status: 400 });
  }

  const db = await getDb();
  const existing = await db
    .select()
    .from(courses)
    .where(and(eq(courses.id, parsed.data.id), eq(courses.userId, auth.user.id)))
    .limit(1);
  if (existing.length === 0) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  await db
    .update(courses)
    .set({
      ...(parsed.data.title !== undefined ? { title: parsed.data.title.trim() } : {}),
      ...(parsed.data.code !== undefined ? { code: parsed.data.code.trim() } : {}),
      ...(parsed.data.term !== undefined ? { term: parsed.data.term.trim() } : {}),
      ...(parsed.data.isFavorite !== undefined ? { isFavorite: parsed.data.isFavorite } : {}),
      ...(parsed.data.restore ? { deletedAt: null } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(courses.id, parsed.data.id), eq(courses.userId, auth.user.id)));

  const [updated] = await db.select().from(courses).where(eq(courses.id, parsed.data.id));
  return NextResponse.json({ course: updated });
}

export async function DELETE(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const id = request.nextUrl.searchParams.get("id");
  const permanent = request.nextUrl.searchParams.get("permanent") === "true";
  if (!id) return NextResponse.json({ error: "Course id required" }, { status: 400 });

  const db = await getDb();
  const existing = await db
    .select({ id: courses.id })
    .from(courses)
    .where(and(eq(courses.id, id), eq(courses.userId, auth.user.id)))
    .limit(1);
  if (existing.length === 0) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  if (permanent) {
    await db.delete(courses).where(and(eq(courses.id, id), eq(courses.userId, auth.user.id)));
  } else {
    await db
      .update(courses)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(courses.id, id), eq(courses.userId, auth.user.id)));
  }

  return NextResponse.json({ ok: true });
}

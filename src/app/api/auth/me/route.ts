import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { profiles, users } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const updateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  bio: z.string().max(400).optional(),
  studyGoal: z.string().max(200).optional(),
  dailyTargetMinutes: z.number().int().min(5).max(480).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const profRows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, auth.user.id))
    .limit(1);

  return NextResponse.json({
    user: auth.user,
    profile: profRows[0] ?? null,
  });
}

export async function PATCH(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid profile payload" }, { status: 400 });
  }

  const db = await getDb();
  if (parsed.data.name) {
    await db
      .update(users)
      .set({ name: parsed.data.name.trim(), updatedAt: new Date() })
      .where(eq(users.id, auth.user.id));
  }

  await db
    .update(profiles)
    .set({
      ...(parsed.data.bio !== undefined ? { bio: parsed.data.bio.trim() } : {}),
      ...(parsed.data.studyGoal !== undefined
        ? { studyGoal: parsed.data.studyGoal.trim() }
        : {}),
      ...(parsed.data.dailyTargetMinutes !== undefined
        ? { dailyTargetMinutes: parsed.data.dailyTargetMinutes }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(profiles.userId, auth.user.id));

  const updated = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, auth.user.id))
    .limit(1);

  return NextResponse.json({ ok: true, profile: updated[0] ?? null });
}

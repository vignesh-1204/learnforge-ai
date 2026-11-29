import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { passwordResetTokens, users } from "@/db/schema";
import { revokeAllUserSessions } from "@/lib/auth/session";
import { generateOpaqueToken, hashPassword, hashToken } from "@/lib/security/crypto";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";

const requestResetSchema = z.object({
  action: z.literal("request"),
  email: z.string().email(),
});

const confirmResetSchema = z.object({
  action: z.literal("confirm"),
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const rate = checkRateLimit(`auth:reset:${ip}`, 15, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many reset requests" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const db = await getDb();

  if (typeof body === "object" && body !== null && (body as { action?: string }).action === "request") {
    const parsed = requestResetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid email required" }, { status: 400 });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const found = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);

    let previewResetToken: string | undefined;
    if (found[0]) {
      const rawToken = generateOpaqueToken(24);
      const tokenHash = hashToken(rawToken);
      await db.insert(passwordResetTokens).values({
        id: crypto.randomUUID(),
        userId: found[0].id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      });
      if (process.env.NODE_ENV === "development" || process.env.VITEST) {
        previewResetToken = rawToken;
      }
    }

    return NextResponse.json({
      ok: true,
      message:
        "If an account exists for that email, a password reset instruction has been issued.",
      ...(previewResetToken ? { previewResetToken } : {}),
    });
  }

  const parsedConfirm = confirmResetSchema.safeParse(body);
  if (!parsedConfirm.success) {
    return NextResponse.json(
      { error: parsedConfirm.error.issues[0]?.message ?? "Invalid reset confirmation" },
      { status: 400 }
    );
  }

  const tokenHash = hashToken(parsedConfirm.data.token.trim());
  const now = new Date();
  const rows = await db
    .select()
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.tokenHash, tokenHash),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, now)
      )
    )
    .limit(1);

  if (rows.length === 0) {
    return NextResponse.json({ error: "Reset token is invalid or expired" }, { status: 400 });
  }

  const record = rows[0];
  const newHash = hashPassword(parsedConfirm.data.newPassword);

  await db
    .update(users)
    .set({ passwordHash: newHash, updatedAt: new Date() })
    .where(eq(users.id, record.userId));

  await db
    .update(passwordResetTokens)
    .set({ usedAt: new Date() })
    .where(eq(passwordResetTokens.id, record.id));

  // Revoke all active sessions on password reset
  await revokeAllUserSessions(record.userId);

  return NextResponse.json({ ok: true, message: "Password updated. Please log in again." });
}

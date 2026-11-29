import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  attachSessionCookie,
  createUserSession,
  initializeUserAccountRecords,
  isHttpsRequest,
} from "@/lib/auth/session";
import { hashPassword } from "@/lib/security/crypto";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";

const signupSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(80),
});

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const rate = checkRateLimit(`auth:signup:${ip}`, 20, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many signup attempts. Try again shortly." }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid registration details" },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const name = parsed.data.name.trim();
  const db = await getDb();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing.length > 0) {
    return NextResponse.json(
      { error: "An account with this email already exists" },
      { status: 409 }
    );
  }

  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(parsed.data.password);

  await db.insert(users).values({
    id: userId,
    email,
    passwordHash,
    name,
    role: "learner",
  });

  const { workspaceId } = await initializeUserAccountRecords(userId, name);
  const { rawToken, expiresAt } = await createUserSession(
    userId,
    request.headers.get("user-agent") ?? undefined
  );

  const response = NextResponse.json(
    {
      user: { id: userId, email, name, role: "learner", workspaceId },
    },
    { status: 201 }
  );
  attachSessionCookie(response, rawToken, expiresAt, isHttpsRequest(request));
  return response;
}

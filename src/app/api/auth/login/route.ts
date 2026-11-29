import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, workspaces } from "@/db/schema";
import { attachSessionCookie, createUserSession, isHttpsRequest } from "@/lib/auth/session";
import { verifyPassword } from "@/lib/security/crypto";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const rate = checkRateLimit(`auth:login:${ip}`, 25, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many login attempts. Try again later." }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid email and password required" }, { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const db = await getDb();
  const found = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const user = found[0];
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  const ws = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.userId, user.id))
    .limit(1);

  const { rawToken, expiresAt } = await createUserSession(
    user.id,
    request.headers.get("user-agent") ?? undefined
  );

  const response = NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      workspaceId: ws[0]?.id ?? "",
    },
  });
  attachSessionCookie(response, rawToken, expiresAt, isHttpsRequest(request));
  return response;
}

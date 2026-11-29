import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { eq, and, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { sessions, users, profiles, workspaces, userSettings } from "@/db/schema";
import { generateOpaqueToken, hashToken } from "@/lib/security/crypto";

export const SESSION_COOKIE_NAME = "lf_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: string;
  workspaceId: string;
}

export function isHttpsRequest(req?: NextRequest | Headers): boolean {
  if (!req) return false;
  if ("headers" in req && typeof req.headers?.get === "function") {
    const proto = req.headers.get("x-forwarded-proto");
    if (proto) return proto.split(",")[0].trim() === "https";
    return req.nextUrl.protocol === "https:";
  }
  const h = req as Headers;
  const proto = h.get("x-forwarded-proto");
  return proto ? proto.split(",")[0].trim() === "https" : false;
}

export async function createUserSession(
  userId: string,
  userAgent?: string
): Promise<{ rawToken: string; expiresAt: Date }> {
  const db = await getDb();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt,
    userAgent: userAgent?.slice(0, 240) ?? null,
  });

  return { rawToken, expiresAt };
}

export function attachSessionCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date,
  secure: boolean
): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: rawToken,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    secure,
  });
}

export function clearSessionCookie(response: NextResponse, secure: boolean): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure,
  });
}

export async function getSessionUser(
  request?: NextRequest
): Promise<AuthenticatedUser | null> {
  const rawToken = request
    ? request.cookies.get(SESSION_COOKIE_NAME)?.value
    : (await cookies()).get(SESSION_COOKIE_NAME)?.value;

  if (!rawToken) return null;

  const db = await getDb();
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];

  let ws = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.userId, row.userId))
    .limit(1);

  if (ws.length === 0) {
    const workspaceId = crypto.randomUUID();
    await db.insert(workspaces).values({
      id: workspaceId,
      userId: row.userId,
      name: "My Study Workspace",
      slug: `ws-${row.userId.slice(0, 8)}`,
    });
    ws = [{ id: workspaceId }];
  }

  return {
    id: row.userId,
    email: row.email,
    name: row.name,
    role: row.role,
    workspaceId: ws[0].id,
  };
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function revokeSingleSession(rawToken: string): Promise<void> {
  const db = await getDb();
  const tokenHash = hashToken(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function initializeUserAccountRecords(
  userId: string,
  name: string
): Promise<{ workspaceId: string }> {
  const db = await getDb();
  const workspaceId = crypto.randomUUID();
  await db.insert(profiles).values({
    id: crypto.randomUUID(),
    userId,
    bio: "",
    studyGoal: "Build lasting mastery across uploaded materials",
    dailyTargetMinutes: 45,
  });
  await db.insert(workspaces).values({
    id: workspaceId,
    userId,
    name: `${name.split(" ")[0] || "My"}'s Workspace`,
    slug: `ws-${userId.slice(0, 8)}`,
  });
  await db.insert(userSettings).values({
    id: crypto.randomUUID(),
    userId,
    theme: "system",
  });
  return { workspaceId };
}

export async function requireApiUser(
  request: NextRequest
): Promise<{ user: AuthenticatedUser } | { response: NextResponse }> {
  const user = await getSessionUser(request);
  if (!user) {
    return {
      response: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export async function getRequestHttpsFlag(): Promise<boolean> {
  const h = await headers();
  return isHttpsRequest(h);
}

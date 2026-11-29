import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  isHttpsRequest,
  revokeSingleSession,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const rawToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    await revokeSingleSession(rawToken);
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response, isHttpsRequest(request));
  return response;
}

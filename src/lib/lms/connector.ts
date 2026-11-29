import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import * as jose from "jose";
import { getDb } from "@/db";
import { ltiNonces } from "@/db/schema";

export interface LmsConnectionStatus {
  provider: "lti_1_3" | "canvas";
  configured: boolean;
  verifiedAgainstLiveTenant: false;
  notice: string;
}

export function getLmsIntegrationStatuses(): LmsConnectionStatus[] {
  const hasLti = Boolean(
    process.env.LTI_CLIENT_ID?.trim() && process.env.LTI_PLATFORM_JWKS_URL?.trim()
  );
  const hasCanvas = Boolean(
    process.env.CANVAS_BASE_URL?.trim() && process.env.CANVAS_API_TOKEN?.trim()
  );
  return [
    {
      provider: "lti_1_3",
      configured: hasLti,
      verifiedAgainstLiveTenant: false,
      notice: hasLti
        ? "LTI 1.3 OIDC launch handler and JWKS verifier configured; not yet tested against live institutional platform."
        : "Extensible LTI 1.3 OIDC/JWKS connector ready. Requires LTI_CLIENT_ID and LTI_PLATFORM_JWKS_URL from your LMS admin.",
    },
    {
      provider: "canvas",
      configured: hasCanvas,
      verifiedAgainstLiveTenant: false,
      notice: hasCanvas
        ? "Canvas REST adapter configured; not yet tested against live Canvas tenant."
        : "Extensible Canvas course-sync adapter ready. Requires Canvas instance URL and OAuth/API token.",
    },
  ];
}

export async function issueLtiLoginState(issuer: string): Promise<{ state: string; nonce: string }> {
  const db = await getDb();
  const state = crypto.randomBytes(24).toString("base64url");
  const nonce = crypto.randomBytes(24).toString("base64url");
  await db.insert(ltiNonces).values({
    id: crypto.randomUUID(),
    nonce,
    state,
    issuer,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  return { state, nonce };
}

export async function verifyLtiLaunchToken(params: {
  idToken: string;
  state: string;
}): Promise<{
  sub: string;
  iss: string;
  courseTitle?: string;
  deploymentId?: string;
}> {
  const clientId = process.env.LTI_CLIENT_ID?.trim();
  const jwksUrl = process.env.LTI_PLATFORM_JWKS_URL?.trim();
  if (!clientId || !jwksUrl) {
    throw new Error("LTI 1.3 is not configured on this server (missing LTI_CLIENT_ID or LTI_PLATFORM_JWKS_URL)");
  }

  const db = await getDb();
  const now = new Date();
  const stateRows = await db
    .select()
    .from(ltiNonces)
    .where(and(eq(ltiNonces.state, params.state), isNull(ltiNonces.usedAt), gt(ltiNonces.expiresAt, now)))
    .limit(1);

  if (stateRows.length === 0) {
    throw new Error("Invalid, expired, or replayed LTI OIDC state");
  }

  const expected = stateRows[0];
  const jwks = jose.createRemoteJWKSet(new URL(jwksUrl));
  const { payload } = await jose.jwtVerify(params.idToken, jwks, {
    issuer: expected.issuer,
    audience: clientId,
  });

  if (payload.nonce !== expected.nonce) {
    throw new Error("LTI nonce mismatch");
  }
  const deploymentId = payload["https://purl.imsglobal.org/spec/lti/claim/deployment_id"];
  if (typeof deploymentId !== "string" || !deploymentId) {
    throw new Error("Missing LTI 1.3 deployment_id claim");
  }

  // Mark nonce as consumed atomically
  await db
    .update(ltiNonces)
    .set({ usedAt: new Date() })
    .where(eq(ltiNonces.id, expected.id));

  const contextClaim = payload["https://purl.imsglobal.org/spec/lti/claim/context"] as
    | { title?: string }
    | undefined;

  return {
    sub: String(payload.sub ?? ""),
    iss: String(payload.iss ?? expected.issuer),
    courseTitle: contextClaim?.title,
    deploymentId,
  };
}

export async function fetchCanvasCourses(baseUrl: string, token: string): Promise<Array<{ id: number; name: string; course_code?: string }>> {
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== "https:") {
    throw new Error("Canvas base URL must use https://");
  }
  const res = await fetch(`${parsed.origin}/api/v1/courses?enrollment_state=active`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Canvas API returned HTTP ${res.status}`);
  }
  return (await res.json()) as Array<{ id: number; name: string; course_code?: string }>;
}

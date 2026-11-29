import { NextRequest } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CSRF_EXEMPT_PATHS = new Set(["/api/lms/lti/launch"]);

export function verifyCsrfOrigin(request: NextRequest): { ok: true } | { ok: false; reason: string } {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return { ok: true };
  }
  if (CSRF_EXEMPT_PATHS.has(request.nextUrl.pathname)) {
    return { ok: true };
  }

  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) {
    return { ok: true };
  }

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host !== host) {
        return { ok: false, reason: "Cross-origin mutating request rejected" };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "Malformed Origin header" };
    }
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const refUrl = new URL(referer);
      if (refUrl.host !== host) {
        return { ok: false, reason: "Cross-origin Referer rejected" };
      }
    } catch {
      return { ok: false, reason: "Malformed Referer header" };
    }
  }

  return { ok: true };
}

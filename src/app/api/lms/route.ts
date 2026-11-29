import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth/session";
import { fetchCanvasCourses, getLmsIntegrationStatuses } from "@/lib/lms/connector";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const canvasTestSchema = z.object({
  baseUrl: z.string().url(),
  apiToken: z.string().min(5),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;
  return NextResponse.json({ integrations: getLmsIntegrationStatuses() });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = canvasTestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid Canvas URL and API token required" }, { status: 400 });
  }

  try {
    const courses = await fetchCanvasCourses(parsed.data.baseUrl, parsed.data.apiToken);
    return NextResponse.json({ ok: true, courses });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Canvas connection check failed",
        verifiedAgainstLiveTenant: false,
      },
      { status: 502 }
    );
  }
}

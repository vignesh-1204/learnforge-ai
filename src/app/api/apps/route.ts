import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { miniApps } from "@/db/schema";
import { generateGroundedCompletion } from "@/lib/ai/router";
import { requireApiUser } from "@/lib/auth/session";
import { buildGroundedContextBlock } from "@/lib/rag/bm25";
import { retrieveGroundedChunks } from "@/lib/rag/retrieve";
import { verifyCsrfOrigin } from "@/lib/security/csrf";

const SANDBOX_CSP_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none';">`;

function enforceSandboxHtmlWrapper(title: string, rawHtml: string): string {
  const safeTitle = title.replace(/[<>&"]/g, "");
  const cleanBody = rawHtml
    .replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "");

  if (/<html[\s>]/i.test(cleanBody)) {
    return cleanBody.replace(/<head([^>]*)>/i, `<head$1>\n${SANDBOX_CSP_META}`);
  }
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  ${SANDBOX_CSP_META}
  <title>${safeTitle}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 16px; background: #0f172a; color: #f8fafc; }
    button { cursor: pointer; background: #4f46e5; color: white; border: 0; padding: 8px 14px; border-radius: 8px; font-weight: 600; }
    input, select { padding: 8px 10px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 16px; margin-bottom: 12px; }
  </style>
</head>
<body>
${cleanBody}
<script>
  try {
    const notifyHeight = () => parent.postMessage({ type: 'learnforge:resize', height: document.documentElement.scrollHeight }, '*');
    window.addEventListener('load', notifyHeight);
    new ResizeObserver(notifyHeight).observe(document.body);
  } catch {}
</script>
</body>
</html>`;
}

const appActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("generate_app"),
    studySetId: z.string().nullable().optional(),
    title: z.string().min(1).max(120),
    prompt: z.string().min(4).max(2000),
  }),
  z.object({
    action: z.literal("save_app"),
    id: z.string().optional(),
    title: z.string().min(1).max(120),
    description: z.string().max(400).optional(),
    prompt: z.string().min(1).max(2000),
    htmlCode: z.string().min(10).max(120_000),
  }),
  z.object({
    action: z.literal("toggle_share"),
    id: z.string().min(1),
    isPublic: z.boolean(),
  }),
]);

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const gallery = request.nextUrl.searchParams.get("gallery") === "true";
  const db = await getDb();

  const whereClause = gallery
    ? q
      ? and(
          eq(miniApps.isPublic, true),
          or(ilike(miniApps.title, `%${q}%`), ilike(miniApps.description, `%${q}%`))
        )
      : eq(miniApps.isPublic, true)
    : q
    ? and(
        eq(miniApps.userId, auth.user.id),
        or(ilike(miniApps.title, `%${q}%`), ilike(miniApps.description, `%${q}%`))
      )
    : eq(miniApps.userId, auth.user.id);

  const list = await db
    .select()
    .from(miniApps)
    .where(whereClause)
    .orderBy(desc(miniApps.updatedAt))
    .limit(50);

  return NextResponse.json({ apps: list });
}

export async function POST(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = appActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid mini-app request" }, { status: 400 });
  }

  const db = await getDb();
  const data = parsed.data;

  if (data.action === "toggle_share") {
    const updated = await db
      .update(miniApps)
      .set({ isPublic: data.isPublic, updatedAt: new Date() })
      .where(and(eq(miniApps.id, data.id), eq(miniApps.userId, auth.user.id)))
      .returning();
    if (updated.length === 0) return NextResponse.json({ error: "Mini-app not found" }, { status: 404 });
    return NextResponse.json({ app: updated[0] });
  }

  if (data.action === "save_app") {
    const wrapped = enforceSandboxHtmlWrapper(data.title, data.htmlCode);
    if (data.id) {
      const updated = await db
        .update(miniApps)
        .set({
          title: data.title.trim(),
          description: data.description?.trim() ?? "",
          prompt: data.prompt.trim(),
          htmlCode: wrapped,
          updatedAt: new Date(),
        })
        .where(and(eq(miniApps.id, data.id), eq(miniApps.userId, auth.user.id)))
        .returning();
      if (updated.length === 0) return NextResponse.json({ error: "Mini-app not found" }, { status: 404 });
      return NextResponse.json({ app: updated[0] });
    }
    const id = crypto.randomUUID();
    const shareSlug = crypto.randomBytes(12).toString("base64url");
    await db.insert(miniApps).values({
      id,
      userId: auth.user.id,
      title: data.title.trim(),
      description: data.description?.trim() ?? "",
      prompt: data.prompt.trim(),
      htmlCode: wrapped,
      shareSlug,
    });
    const [created] = await db.select().from(miniApps).where(eq(miniApps.id, id));
    return NextResponse.json({ app: created }, { status: 201 });
  }

  // generate_app
  const ranked = data.studySetId
    ? await retrieveGroundedChunks({
        userId: auth.user.id,
        studySetId: data.studySetId,
        query: `${data.title} ${data.prompt}`,
        topK: 4,
      })
    : [];
  const contextXml = buildGroundedContextBlock(ranked);

  const ai = await generateGroundedCompletion(auth.user.id, {
    tier: "fast",
    system: `Build a self-contained interactive HTML+CSS+JS educational micro-app snippet (without external CDN scripts or network calls) matching the user's request and grounded in <retrieved_sources>. Output ONLY HTML/JS markup.`,
    messages: [
      {
        role: "user",
        content: `App Title: ${data.title}\nGoal: ${data.prompt}\n\n${contextXml}`,
      },
    ],
  });

  const concepts = ranked.map((r) => ({
    title: r.chunk.headingPath || `Page ${r.citation.pageNumber}`,
    detail: r.chunk.content.slice(0, 180).replace(/[`<>]/g, ""),
  }));

  const safeItemsJson = JSON.stringify(
    concepts.length > 0
      ? concepts
      : [
          { title: "Core Principle", detail: "Adjust parameters to observe how causal factors respond." },
          { title: "Self-Test Prompt", detail: "Predict the outcome before clicking Cycle." },
        ]
  ).replace(/</g, "\\u003c");

  const demoFallbackHtml = `<div class="card">
  <h2 style="margin-top:0">${data.title.replace(/[<>&]/g, "")}</h2>
  <p style="color:#94a3b8">Interactive study simulator (${data.prompt.slice(0, 100).replace(/[<>&]/g, "")})</p>
  <label for="slider">Practice Intensity / Parameter: <strong id="val">50</strong>%</label><br/>
  <input id="slider" type="range" min="10" max="100" value="50" style="width:100%;margin:10px 0" />
  <div id="output" class="card" style="background:#0f172a"></div>
  <button id="nextBtn" type="button">Cycle Grounded Concept</button>
</div>
<script>
  const items = ${safeItemsJson};
  let idx = 0;
  const slider = document.getElementById('slider');
  const val = document.getElementById('val');
  const out = document.getElementById('output');
  const render = () => {
    val.textContent = slider.value;
    const item = items[idx % items.length];
    out.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = String(item.title || '');
    const p = document.createElement('p');
    p.style.cssText = 'margin:6px 0 0;color:#cbd5e1';
    p.textContent = String(item.detail || '') + ' (Scale: ' + slider.value + '%)';
    out.append(strong, p);
  };
  slider.addEventListener('input', render);
  document.getElementById('nextBtn').addEventListener('click', () => { idx++; render(); });
  render();
</script>`;

  const rawCode = ai.isDemo
    ? demoFallbackHtml
    : ai.text
        .replace(/^```html\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();

  const wrappedHtml = enforceSandboxHtmlWrapper(data.title, rawCode);
  const id = crypto.randomUUID();
  const shareSlug = crypto.randomBytes(12).toString("base64url");

  await db.insert(miniApps).values({
    id,
    userId: auth.user.id,
    studySetId: data.studySetId ?? null,
    title: data.title.trim(),
    description: data.prompt.slice(0, 200),
    prompt: data.prompt.trim(),
    htmlCode: wrappedHtml,
    shareSlug,
    isPublic: false,
    isDemo: ai.isDemo,
  });

  const [created] = await db.select().from(miniApps).where(eq(miniApps.id, id));
  return NextResponse.json({ app: created }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Mini-app id required" }, { status: 400 });

  const db = await getDb();
  await db
    .delete(miniApps)
    .where(and(eq(miniApps.id, id), eq(miniApps.userId, auth.user.id)));
  return NextResponse.json({ ok: true });
}

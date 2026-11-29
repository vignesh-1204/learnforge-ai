import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { userSettings, type EncryptedSecretBlob } from "@/db/schema";
import { requireApiUser } from "@/lib/auth/session";
import { encryptUserSecret } from "@/lib/security/crypto";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { isLocalModelUrlPermitted } from "@/lib/security/ssrf";

const patchSettingsSchema = z.object({
  theme: z.enum(["system", "light", "dark"]).optional(),
  fastModel: z.string().min(1).max(100).optional(),
  reasoningModel: z.string().min(1).max(100).optional(),
  embeddingModel: z.string().min(1).max(100).optional(),
  voiceProvider: z.enum(["openai", "browser"]).optional(),
  preferredProvider: z.enum(["auto", "openai", "gemini", "anthropic", "local", "demo"]).optional(),
  localModelUrl: z.string().max(300).optional(),
  apiKeys: z
    .object({
      openai: z.string().max(300).optional(),
      gemini: z.string().max(300).optional(),
      anthropic: z.string().max(300).optional(),
    })
    .optional(),
  clearProviders: z.array(z.enum(["openai", "gemini", "anthropic"])).optional(),
});

function formatPublicSettings(row: typeof userSettings.$inferSelect | undefined) {
  const keys = row?.encryptedKeysJson ?? {};
  return {
    theme: row?.theme ?? "system",
    fastModel: row?.fastModel ?? "gpt-4o-mini",
    reasoningModel: row?.reasoningModel ?? "gpt-4o",
    embeddingModel: row?.embeddingModel ?? "text-embedding-3-small",
    voiceProvider: row?.voiceProvider ?? "openai",
    preferredProvider: row?.preferredProvider ?? "auto",
    localModelUrl: row?.localModelUrl ?? "",
    localModelAllowedInRuntime:
      process.env.VERCEL !== "1" || process.env.ALLOW_LOCAL_MODEL_URL === "true",
    serverEnvProviders: {
      openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    },
    byokConfigured: {
      openai: Boolean(keys.openai),
      openaiHint: keys.openai?.hint ?? null,
      gemini: Boolean(keys.gemini),
      geminiHint: keys.gemini?.hint ?? null,
      anthropic: Boolean(keys.anthropic),
      anthropicHint: keys.anthropic?.hint ?? null,
    },
  };
}

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const db = await getDb();
  const rows = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, auth.user.id))
    .limit(1);

  return NextResponse.json({ settings: formatPublicSettings(rows[0]) });
}

export async function PATCH(request: NextRequest) {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) return NextResponse.json({ error: csrf.reason }, { status: 403 });

  const auth = await requireApiUser(request);
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = patchSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings payload" }, { status: 400 });
  }

  if (parsed.data.localModelUrl && parsed.data.localModelUrl.trim()) {
    if (!isLocalModelUrlPermitted(parsed.data.localModelUrl)) {
      return NextResponse.json(
        {
          error:
            "Local model URL is either invalid or blocked on multi-tenant cloud runtime (requires ALLOW_LOCAL_MODEL_URL=true)",
        },
        { status: 400 }
      );
    }
  }

  const db = await getDb();
  const existingRows = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, auth.user.id))
    .limit(1);
  const existing = existingRows[0];
  const nextEncrypted: Record<string, EncryptedSecretBlob> = {
    ...(existing?.encryptedKeysJson ?? {}),
  };

  if (parsed.data.clearProviders) {
    for (const p of parsed.data.clearProviders) {
      delete nextEncrypted[p];
    }
  }
  if (parsed.data.apiKeys) {
    for (const prov of ["openai", "gemini", "anthropic"] as const) {
      const val = parsed.data.apiKeys[prov]?.trim();
      if (val) {
        nextEncrypted[prov] = encryptUserSecret(val, auth.user.id, prov);
      }
    }
  }

  await db
    .update(userSettings)
    .set({
      ...(parsed.data.theme ? { theme: parsed.data.theme } : {}),
      ...(parsed.data.fastModel ? { fastModel: parsed.data.fastModel.trim() } : {}),
      ...(parsed.data.reasoningModel ? { reasoningModel: parsed.data.reasoningModel.trim() } : {}),
      ...(parsed.data.embeddingModel ? { embeddingModel: parsed.data.embeddingModel.trim() } : {}),
      ...(parsed.data.voiceProvider ? { voiceProvider: parsed.data.voiceProvider } : {}),
      ...(parsed.data.preferredProvider ? { preferredProvider: parsed.data.preferredProvider } : {}),
      ...(parsed.data.localModelUrl !== undefined
        ? { localModelUrl: parsed.data.localModelUrl.trim() }
        : {}),
      encryptedKeysJson: nextEncrypted,
      updatedAt: new Date(),
    })
    .where(eq(userSettings.userId, auth.user.id));

  const updated = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, auth.user.id))
    .limit(1);

  return NextResponse.json({ ok: true, settings: formatPublicSettings(updated[0]) });
}

import crypto from "node:crypto";
import type { EncryptedSecretBlob } from "@/db/schema";

const KEY_VERSION = 1;
const PBKDF_KEY_LEN = 64;
const DEV_FALLBACK_AUTH_SECRET = "learnforge-dev-only-auth-secret-not-for-prod";
const DEV_FALLBACK_BYOK_KEY = "learnforge-dev-only-byok-key-32-bytes!!";

function isProdRuntime(): boolean {
  return process.env.NODE_ENV === "production" && !process.env.VITEST;
}

export function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (isProdRuntime() && process.env.VERCEL === "1") {
    throw new Error("AUTH_SECRET must be configured in production environment");
  }
  return DEV_FALLBACK_AUTH_SECRET;
}

function getByokKeyBytes(): Buffer {
  const raw = process.env.BYOK_ENCRYPTION_KEY?.trim();
  if (raw && raw.length >= 32) {
    // Derive an exact 32-byte key from configured secret independently of AUTH_SECRET.
    return crypto.createHash("sha256").update(raw, "utf8").digest();
  }
  if (isProdRuntime() && process.env.VERCEL === "1") {
    throw new Error(
      "BYOK_ENCRYPTION_KEY (independent 32+ char secret) must be configured in production"
    );
  }
  return crypto.createHash("sha256").update(DEV_FALLBACK_BYOK_KEY, "utf8").digest();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, PBKDF_KEY_LEN).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, PBKDF_KEY_LEN);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(rawToken: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(rawToken, "utf8")
    .digest("hex");
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function encryptUserSecret(
  plaintext: string,
  userId: string,
  provider: string
): EncryptedSecretBlob {
  const key = getByokKeyBytes();
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(`${userId}:${provider}:v${KEY_VERSION}`, "utf8");
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const trimmed = plaintext.trim();
  const hint =
    trimmed.length >= 8
      ? `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`
      : `${trimmed.slice(0, 2)}***`;
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: KEY_VERSION,
    hint,
  };
}

export function decryptUserSecret(
  blob: EncryptedSecretBlob,
  userId: string,
  provider: string
): string {
  const key = getByokKeyBytes();
  const iv = Buffer.from(blob.iv, "base64");
  const authTag = Buffer.from(blob.authTag, "base64");
  const ciphertext = Buffer.from(blob.ciphertext, "base64");
  const aad = Buffer.from(`${userId}:${provider}:v${blob.keyVersion}`, "utf8");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

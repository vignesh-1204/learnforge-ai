import { describe, expect, it } from "vitest";
import {
  decryptUserSecret,
  encryptUserSecret,
  hashPassword,
  verifyPassword,
} from "@/lib/security/crypto";
import { isBlockedIp, validateSafePublicUrl } from "@/lib/security/ssrf";
import { validateUploadedFile } from "@/lib/ingestion/validation";

describe("Security primitives", () => {
  it("hashes and verifies passwords with scrypt timingSafeEqual", () => {
    const hash = hashPassword("CorrectHorseBatteryStaple!");
    expect(verifyPassword("CorrectHorseBatteryStaple!", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("encrypts BYOK keys with AES-256-GCM bound to userId and provider AAD", () => {
    const blob = encryptUserSecret("sk-test-secret-key-987654", "user-1", "openai");
    expect(blob.ciphertext).not.toContain("987654");
    expect(blob.hint).toBe("sk-t...7654");
    expect(decryptUserSecret(blob, "user-1", "openai")).toBe("sk-test-secret-key-987654");
    expect(() => decryptUserSecret(blob, "user-2", "openai")).toThrow();
    expect(() => decryptUserSecret(blob, "user-1", "anthropic")).toThrow();
  });

  it("blocks private, loopback, link-local, and IPv6 mapped SSRF targets", async () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("10.12.0.5")).toBe(true);
    expect(isBlockedIp("192.168.1.10")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("93.184.216.34")).toBe(false);

    await expect(validateSafePublicUrl("http://127.0.0.1:8080/secret")).rejects.toThrow();
    await expect(validateSafePublicUrl("http://169.254.169.254/latest/meta-data")).rejects.toThrow();
    await expect(validateSafePublicUrl("ftp://example.com/file.txt")).rejects.toThrow();
  });

  it("validates uploaded file extensions and magic bytes", () => {
    const validPdf = Buffer.from("%PDF-1.4\n%fake-body", "ascii");
    expect(validateUploadedFile("lecture.pdf", "application/pdf", validPdf).valid).toBe(true);

    const spoofedPdf = Buffer.from("<html><script>alert(1)</script></html>", "utf8");
    expect(validateUploadedFile("evil.pdf", "application/pdf", spoofedPdf).valid).toBe(false);

    const pngHeader = Buffer.from("89504e470d0a1a0a0000000d", "hex");
    expect(validateUploadedFile("diagram.png", "image/png", pngHeader).valid).toBe(true);

    const badExe = Buffer.from("MZ9000", "ascii");
    expect(validateUploadedFile("virus.exe", "application/octet-stream", badExe).valid).toBe(false);
  });
});

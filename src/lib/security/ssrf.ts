import dns from "node:dns/promises";
import net from "node:net";

const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

function ipv4ToInt(ip: string): number {
  return ip
    .split(".")
    .map((octet) => Number.parseInt(octet, 10))
    .reduce((acc, part) => ((acc << 8) | (part & 0xff)) >>> 0, 0);
}

function inCidr4(ip: string, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (net.isIPv4(ip)) {
    return (
      inCidr4(ip, "0.0.0.0", 8) ||
      inCidr4(ip, "10.0.0.0", 8) ||
      inCidr4(ip, "100.64.0.0", 10) ||
      inCidr4(ip, "127.0.0.0", 8) ||
      inCidr4(ip, "169.254.0.0", 16) ||
      inCidr4(ip, "172.16.0.0", 12) ||
      inCidr4(ip, "192.0.0.0", 24) ||
      inCidr4(ip, "192.168.0.0", 16) ||
      inCidr4(ip, "198.18.0.0", 15) ||
      inCidr4(ip, "224.0.0.0", 4) ||
      inCidr4(ip, "240.0.0.0", 4)
    );
  }
  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // fc00::/7 ULA
    if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith("::ffff:")) {
      const embedded = ip.slice("::ffff:".length);
      if (net.isIPv4(embedded)) return isBlockedIp(embedded);
      return true;
    }
    return false;
  }
  return true;
}

export async function validateSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are permitted");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded credentials in URLs are not permitted");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Private or loopback hostnames are blocked");
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error("Blocked private/loopback IP address");
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (records.length === 0) {
    throw new Error("Hostname failed DNS resolution");
  }
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error("Resolved IP belongs to a restricted network range");
    }
  }
  return parsed;
}

export async function safeFetchPublicText(
  rawUrl: string
): Promise<{ finalUrl: string; contentType: string; body: string }> {
  let currentUrl = await validateSafePublicUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "LearnForgeBot/1.0 (+https://learnforge.app)",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          throw new Error("Redirect response missing location header");
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error("Too many redirects");
        }
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await validateSafePublicUrl(nextUrl.toString());
        continue;
      }

      if (!response.ok) {
        throw new Error(`Remote server returned HTTP ${response.status}`);
      }

      const contentLength = Number(response.headers.get("content-length") ?? 0);
      if (contentLength > MAX_HTML_BYTES) {
        throw new Error("Remote document exceeds 5 MB limit");
      }

      const reader = response.body?.getReader();
      if (!reader) {
        return {
          finalUrl: currentUrl.toString(),
          contentType: response.headers.get("content-type") ?? "text/plain",
          body: "",
        };
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_HTML_BYTES) {
            await reader.cancel();
            throw new Error("Remote document exceeded 5 MB streaming cap");
          }
          chunks.push(value);
        }
      }

      const decoder = new TextDecoder("utf-8", { fatal: false });
      const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      return {
        finalUrl: currentUrl.toString(),
        contentType: response.headers.get("content-type") ?? "text/html",
        body: decoder.decode(merged),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Failed to fetch remote resource");
}

export function isLocalModelUrlPermitted(urlStr: string): boolean {
  if (!urlStr.trim()) return false;
  if (process.env.VERCEL === "1" && process.env.ALLOW_LOCAL_MODEL_URL !== "true") {
    return false;
  }
  try {
    const parsed = new URL(urlStr.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

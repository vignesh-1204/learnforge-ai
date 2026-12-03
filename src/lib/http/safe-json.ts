/**
 * Parses a Fetch Response body as JSON without throwing opaque SyntaxError
 * messages when upstream gateways or API routes return HTML/text errors.
 */
export async function parseJsonResponse<T>(
  res: Response,
  fallbackError = "Request failed"
): Promise<T> {
  const raw = await res.text();
  let parsed: unknown = null;
  if (raw.trim().length > 0) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      if (!res.ok) {
        const preview = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
        throw new Error(
          preview
            ? `${fallbackError} (HTTP ${res.status}): ${preview}`
            : `${fallbackError} (HTTP ${res.status})`
        );
      }
      throw new Error(`Invalid JSON response from server (HTTP ${res.status})`);
    }
  }

  if (!res.ok) {
    const errObj = parsed as { error?: unknown; message?: unknown } | null;
    const msg =
      (typeof errObj?.error === "string" && errObj.error) ||
      (typeof errObj?.message === "string" && errObj.message) ||
      `${fallbackError} (HTTP ${res.status})`;
    throw new Error(msg);
  }

  if (parsed === null) {
    throw new Error(`Empty response body from server (HTTP ${res.status})`);
  }
  return parsed as T;
}

/**
 * Fetches JSON safely with structured error extraction and non-JSON protection.
 */
export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackError = "Request failed"
): Promise<T> {
  const res = await fetch(input, init);
  return parseJsonResponse<T>(res, fallbackError);
}

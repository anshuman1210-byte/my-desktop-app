/**
 * Pure helpers for classifying transient Cloud Sync network/gateway errors,
 * redacting sensitive credentials, and producing human-friendly messages.
 */

export function redactSecrets(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(
      /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g,
      "[JWT_REDACTED]",
    )
    .replace(
      /\b(?:sb_(?:publishable|secret)|ilaw|ilw)_[A-Za-z0-9_-]{8,}\b/g,
      "[TOKEN_REDACTED]",
    );
}

/** Transient reverse-proxy / origin-restart HTTP statuses (502/503/504 and Cloudflare 520-526). */
export function isTransientGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 526);
}

/** Detects WebKit/Chromium/Firefox fetch transport errors (including CORS-less 52x responses). */
export function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg === "load failed" ||
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("the internet connection appears to be offline")
  );
}

export function friendlyNetworkError(err: unknown): Error {
  if (err instanceof DOMException && err.name === "AbortError") {
    return new Error("Cloud Sync request timed out. Check your connection and try again.");
  }
  if (isTransientNetworkError(err)) {
    return new Error(
      "Could not reach Supabase Cloud (network offline or temporary server restart). Tap Retry in a moment.",
    );
  }
  if (err instanceof Error) {
    return new Error(redactSecrets(err.message));
  }
  return new Error("Cloud Sync network request failed.");
}

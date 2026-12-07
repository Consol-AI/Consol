/**
 * Connector failures are always `ConnectorError`s with a fixed, user-safe
 * message. Raw provider text only ever goes to `detail`, which is redacted
 * before it is stored anywhere.
 */

export type ConnectorErrorCode =
  /** Credentials missing, revoked, or refresh failed → reconnect. */
  | "auth"
  /** Connector needs setup (e.g. choose a property) or a fact key clashes. */
  | "config"
  /** Provider asked us to slow down; retried after `retryAfterMs`. */
  | "rate_limited"
  /** Network, timeout, 5xx: retried with backoff. */
  | "transient"
  /** Anything else; not retried. */
  | "permanent"
  /** A write was attempted on a read-only connection. */
  | "write_not_enabled";

const SAFE_MESSAGES: Record<ConnectorErrorCode, string> = {
  auth: "Reconnect required",
  config: "Connector needs setup",
  rate_limited: "Provider rate-limited us; retrying later",
  transient: "Provider unavailable; will retry",
  permanent: "Unexpected error",
  write_not_enabled: "Write access is not enabled for this connector",
};

export function safeMessageFor(code: ConnectorErrorCode): string {
  return SAFE_MESSAGES[code];
}

export function isConnectorErrorCode(value: unknown): value is ConnectorErrorCode {
  return typeof value === "string" && value in SAFE_MESSAGES;
}

export class ConnectorError extends Error {
  readonly code: ConnectorErrorCode;
  /** Shown to people and Forge. Never contains provider text or secrets. */
  readonly safeMessage: string;
  /** Internal detail (redacted before storage). */
  readonly detail: string;
  readonly retryAfterMs: number | null;

  constructor(
    code: ConnectorErrorCode,
    options: { safeMessage?: string; detail?: string; retryAfterMs?: number } = {},
  ) {
    const safeMessage = options.safeMessage ?? safeMessageFor(code);
    super(safeMessage);
    this.name = "ConnectorError";
    this.code = code;
    this.safeMessage = safeMessage;
    this.detail = options.detail ?? "";
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

export function isConnectorError(error: unknown): error is ConnectorError {
  return error instanceof ConnectorError;
}

/** Normalize anything thrown by an adapter into a ConnectorError. */
export function toConnectorError(error: unknown): ConnectorError {
  if (error instanceof ConnectorError) return error;
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return new ConnectorError("transient", { detail });
    }
    // undici network failures surface as TypeError("fetch failed").
    if (error.name === "TypeError" && /fetch failed|network/i.test(error.message)) {
      return new ConnectorError("transient", { detail });
    }
  }
  return new ConnectorError("permanent", { detail });
}

function retryAfterMs(response: Response): number | undefined {
  const raw = response.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

/**
 * Map a non-OK provider response to the standard codes. Adapters call this
 * instead of inventing their own classification.
 */
export function connectorErrorFromResponse(
  response: Response,
  context = "Provider request",
): ConnectorError {
  const detail = `${context} failed (${response.status})`;
  if (response.status === 401 || response.status === 403) {
    return new ConnectorError("auth", { detail });
  }
  if (response.status === 429) {
    return new ConnectorError("rate_limited", {
      detail,
      retryAfterMs: retryAfterMs(response) ?? 60_000,
    });
  }
  if (response.status >= 500 || response.status === 408) {
    return new ConnectorError("transient", { detail });
  }
  return new ConnectorError("permanent", { detail });
}

/**
 * Read-only by default: only `scopes.read` is requested until a workspace
 * explicitly opts into writes (access_mode = readwrite).
 */
import { ConnectorError } from "@/lib/connectors/errors";
import type {
  ConnectorAccessMode,
  OAuth2AuthSpec,
} from "@/lib/connectors/types";

export function isAccessMode(value: unknown): value is ConnectorAccessMode {
  return value === "read" || value === "readwrite";
}

export function normalizeAccessMode(value: unknown): ConnectorAccessMode {
  return value === "readwrite" ? "readwrite" : "read";
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((s) => s.trim()).filter(Boolean))];
}

/** Scopes to request for a mode. Write scopes only when mode is readwrite. */
export function requestedScopes(
  auth: Pick<OAuth2AuthSpec, "scopes">,
  mode: ConnectorAccessMode,
): string[] {
  const read = auth.scopes.read;
  const write = mode === "readwrite" ? (auth.scopes.write ?? []) : [];
  return unique([...read, ...write]);
}

export function hasWriteScopes(auth: Pick<OAuth2AuthSpec, "scopes">): boolean {
  return (auth.scopes.write ?? []).length > 0;
}

/**
 * Providers echo some scopes in a long form (Google returns `email` as
 * `https://www.googleapis.com/auth/userinfo.email`). Compare canonically.
 */
const SCOPE_ALIASES: Record<string, string> = {
  "https://www.googleapis.com/auth/userinfo.email": "email",
  "https://www.googleapis.com/auth/userinfo.profile": "profile",
};

function canonical(scope: string): string {
  return SCOPE_ALIASES[scope] ?? scope;
}

export function parseScopeList(raw: string | undefined | null): string[] {
  return unique((raw ?? "").split(/[\s,]+/));
}

export type GrantedScopeCheck =
  | {
      ok: true;
      /** What to store: granted ∩ requested (or requested if not echoed). */
      scope: string;
      /** Extra, non-write scopes the provider added; stored without them. */
      extra: string[];
    }
  | { ok: false; reason: "write_scope_in_read_mode"; extra: string[] };

/**
 * Check the scopes the provider actually granted. A write scope granted to a
 * read-mode connection is rejected outright; other extras are dropped from
 * the stored scope and reported as a warning.
 */
export function checkGrantedScopes(input: {
  auth: Pick<OAuth2AuthSpec, "scopes">;
  mode: ConnectorAccessMode;
  granted: string | undefined | null;
}): GrantedScopeCheck {
  const requested = requestedScopes(input.auth, input.mode);
  const grantedList = parseScopeList(input.granted);
  // Many providers omit `scope` when it equals the request.
  if (grantedList.length === 0) {
    return { ok: true, scope: requested.join(" "), extra: [] };
  }
  const requestedCanon = new Set(requested.map(canonical));
  const writeCanon = new Set((input.auth.scopes.write ?? []).map(canonical));
  const extra = grantedList.filter((s) => !requestedCanon.has(canonical(s)));
  if (
    input.mode === "read" &&
    extra.some((s) => writeCanon.has(canonical(s)))
  ) {
    return { ok: false, reason: "write_scope_in_read_mode", extra };
  }
  const kept = grantedList.filter((s) => requestedCanon.has(canonical(s)));
  return { ok: true, scope: kept.join(" "), extra };
}

/** Guard for any provider write. Sync must never need this. */
export function assertWriteAllowed(mode: ConnectorAccessMode): void {
  if (mode !== "readwrite") {
    throw new ConnectorError("write_not_enabled");
  }
}

/**
 * Thin, read-only Search Console REST helpers. Every request goes through
 * `ctx.fetch` with a token from `ctx.getAccessToken()`; failures become
 * `ConnectorError`s whose user-facing text is fixed wording. Raw provider
 * text never leaves this module (only the HTTP status goes into `detail`).
 */
import {
  ConnectorError,
  connectorErrorFromResponse,
} from "@/lib/connectors/errors";
import type { ConnectorContext } from "@/lib/connectors/types";

export const SEARCH_CONSOLE_API = "https://www.googleapis.com/webmasters/v3";

/** Shown when the selected property is missing or no longer readable. */
export const NO_PROPERTY_ACCESS = "No access to the selected property";

export type SearchConsoleSite = {
  siteUrl: string;
  permissionLevel: string;
};

export type SearchAnalyticsRow = {
  keys?: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type SearchAnalyticsRequest = {
  startDate: string;
  endDate: string;
  dimensions?: Array<"query" | "page">;
  rowLimit?: number;
  startRow?: number;
};

/** The slice of the adapter context these helpers need. */
export type SearchConsoleClient = Pick<ConnectorContext, "getAccessToken" | "fetch">;

async function request(
  ctx: SearchConsoleClient,
  url: string,
  init: RequestInit,
  label: string,
  /** What a 403 means for this call. */
  forbidden: "auth" | "property",
): Promise<unknown> {
  const token = await ctx.getAccessToken();
  const response = await ctx.fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
  if (response.ok) return response.json();
  if (response.status === 403 && forbidden === "property") {
    // The token works (sites.list passed) but this property is off-limits:
    // reconnecting won't help, choosing another property might.
    throw new ConnectorError("config", {
      safeMessage: NO_PROPERTY_ACCESS,
      detail: `${label} failed (403)`,
    });
  }
  // 401/403 → auth, 429 → rate_limited, 5xx/408 → transient, else permanent.
  throw connectorErrorFromResponse(response, label);
}

/** Properties the connected Google account can see (`sites.list`). */
export async function listSites(ctx: SearchConsoleClient): Promise<SearchConsoleSite[]> {
  const json = (await request(
    ctx,
    `${SEARCH_CONSOLE_API}/sites`,
    { method: "GET" },
    "GET sites",
    "auth",
  )) as { siteEntry?: Array<{ siteUrl?: unknown; permissionLevel?: unknown }> } | null;
  return (json?.siteEntry ?? [])
    .filter((entry): entry is { siteUrl: string; permissionLevel?: unknown } =>
      typeof entry.siteUrl === "string" && entry.siteUrl.length > 0,
    )
    .map((entry) => ({
      siteUrl: entry.siteUrl,
      permissionLevel:
        typeof entry.permissionLevel === "string" ? entry.permissionLevel : "unknown",
    }));
}

/** Verified properties only: `siteUnverifiedUser` entries can't be queried. */
export function readableSites(sites: SearchConsoleSite[]): SearchConsoleSite[] {
  return sites.filter((site) => site.permissionLevel !== "siteUnverifiedUser");
}

/**
 * Validate one row. A malformed row fails the sync rather than being dropped
 * or defaulted: a skipped row would silently change counts and totals.
 */
function toRow(raw: unknown): SearchAnalyticsRow {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const nums = [r.clicks, r.impressions, r.ctr, r.position];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new ConnectorError("permanent", {
      detail: "searchAnalytics.query returned a row without numeric metrics",
    });
  }
  return {
    keys: Array.isArray(r.keys) ? r.keys.map(String) : undefined,
    clicks: r.clicks as number,
    impressions: r.impressions as number,
    ctr: r.ctr as number,
    position: r.position as number,
  };
}

/**
 * One `searchAnalytics.query` page for a property. Always asks for
 * `dataState: "final"` so values don't change after they are stored.
 */
export async function querySearchAnalytics(
  ctx: SearchConsoleClient,
  siteUrl: string,
  body: SearchAnalyticsRequest,
): Promise<SearchAnalyticsRow[]> {
  const json = (await request(
    ctx,
    `${SEARCH_CONSOLE_API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, dataState: "final" }),
    },
    "POST searchAnalytics.query",
    "property",
  )) as { rows?: unknown[] } | null;
  return (json?.rows ?? []).map(toRow);
}

import type { FetchLike } from "@/lib/google-auth/oidc";

const SITES_URL = "https://www.googleapis.com/webmasters/v3/sites";
const SEARCH_ANALYTICS_URL =
  "https://www.googleapis.com/webmasters/v3/sites/{siteUrl}/searchAnalytics/query";
const REQUEST_TIMEOUT_MS = 15_000;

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

export type SearchAnalyticsQuery = {
  siteUrl: string;
  startDate: string;
  endDate: string;
  dimensions?: Array<
    "date" | "query" | "page" | "country" | "device" | "searchAppearance"
  >;
  rowLimit?: number;
  startRow?: number;
};

async function gscFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {},
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  return fetchImpl(url, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers ?? {}),
    },
    signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

/** List Search Console properties the token can see. */
export async function listSearchConsoleSites(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<SearchConsoleSite[]> {
  const response = await gscFetch(SITES_URL, accessToken, {}, fetchImpl);
  if (!response.ok) {
    throw new Error(`Search Console sites.list failed (${response.status})`);
  }
  const json = (await response.json()) as {
    siteEntry?: Array<{ siteUrl?: string; permissionLevel?: string }>;
  };
  return (json.siteEntry ?? [])
    .filter((entry): entry is { siteUrl: string; permissionLevel: string } =>
      Boolean(entry.siteUrl),
    )
    .map((entry) => ({
      siteUrl: entry.siteUrl,
      permissionLevel: entry.permissionLevel ?? "unknown",
    }));
}

/** Query Search Analytics for one property (clicks, impressions, etc.). */
export async function querySearchAnalytics(
  accessToken: string,
  query: SearchAnalyticsQuery,
  fetchImpl: FetchLike = fetch,
): Promise<SearchAnalyticsRow[]> {
  const encodedSite = encodeURIComponent(query.siteUrl);
  const url = SEARCH_ANALYTICS_URL.replace("{siteUrl}", encodedSite);
  const response = await gscFetch(
    url,
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: query.startDate,
        endDate: query.endDate,
        dimensions: query.dimensions,
        rowLimit: query.rowLimit ?? 25,
        startRow: query.startRow ?? 0,
      }),
    },
    fetchImpl,
  );
  if (!response.ok) {
    throw new Error(
      `Search Console searchAnalytics.query failed (${response.status})`,
    );
  }
  const json = (await response.json()) as { rows?: SearchAnalyticsRow[] };
  return json.rows ?? [];
}

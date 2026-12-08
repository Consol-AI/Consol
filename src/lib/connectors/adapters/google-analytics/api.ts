/**
 * Thin, read-only Google Analytics (GA4) REST helpers: the Admin API for
 * listing properties and the Data API for reports. Every request goes through
 * `ctx.fetch` with a token from `ctx.getAccessToken()`. Failures become
 * `ConnectorError`s with fixed wording; raw provider text never leaves this
 * module (only the HTTP status goes into `detail`).
 */
import {
  ConnectorError,
  connectorErrorFromResponse,
} from "@/lib/connectors/errors";
import type { ConnectorContext } from "@/lib/connectors/types";

export const GA_ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";
export const GA_DATA_API = "https://analyticsdata.googleapis.com/v1beta";

/** Shown when the selected property is missing or no longer readable. */
export const NO_PROPERTY_ACCESS = "No access to the selected Google Analytics property";

/** Pages of accountSummaries before stopping (quota guard). */
const MAX_SUMMARY_PAGES = 10;

export type AnalyticsProperty = {
  /** Resource name, e.g. `properties/123456789`. */
  property: string;
  displayName: string;
  account: string;
};

/** One report row: dimension values plus metric values keyed by metric name. */
export type ReportRow = {
  dimensions: string[];
  metrics: Record<string, number>;
};

export type ReportResult = {
  rows: ReportRow[];
  /** Total rows the report has (may exceed `rows.length` when limited). */
  rowCount: number;
  currencyCode?: string;
  timeZone?: string;
  /** GA applied thresholding (small values withheld for privacy). */
  thresholded: boolean;
  /** GA sampled the data. */
  sampled: boolean;
};

export type ReportRequest = {
  startDate: string;
  endDate: string;
  metrics: string[];
  dimensions?: string[];
  limit?: number;
  /** Sort descending by this metric. */
  orderByMetric?: string;
};

/** The slice of the adapter context these helpers need. */
export type AnalyticsClient = Pick<ConnectorContext, "getAccessToken" | "fetch">;

/** `properties/123` → true; anything else is rejected before it hits a URL. */
export function isPropertyName(value: string): boolean {
  return /^properties\/\d{1,20}$/.test(value);
}

async function request(
  ctx: AnalyticsClient,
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
  if ((response.status === 403 || response.status === 404) && forbidden === "property") {
    // The token works (accountSummaries passed) but this property is
    // off-limits: reconnecting won't help, choosing another property might.
    throw new ConnectorError("config", {
      safeMessage: NO_PROPERTY_ACCESS,
      detail: `${label} failed (${response.status})`,
    });
  }
  // 401/403 → auth, 429 → rate_limited, 5xx/408 → transient, else permanent.
  throw connectorErrorFromResponse(response, label);
}

/** GA4 properties the connected Google account can read (`accountSummaries.list`). */
export async function listProperties(ctx: AnalyticsClient): Promise<AnalyticsProperty[]> {
  const properties: AnalyticsProperty[] = [];
  let pageToken = "";
  for (let page = 0; page < MAX_SUMMARY_PAGES; page += 1) {
    const qs = new URLSearchParams({ pageSize: "200" });
    if (pageToken) qs.set("pageToken", pageToken);
    const json = (await request(
      ctx,
      `${GA_ADMIN_API}/accountSummaries?${qs}`,
      { method: "GET" },
      "GET accountSummaries",
      "auth",
    )) as {
      accountSummaries?: Array<{
        displayName?: unknown;
        propertySummaries?: Array<{ property?: unknown; displayName?: unknown }>;
      }>;
      nextPageToken?: unknown;
    } | null;

    for (const account of json?.accountSummaries ?? []) {
      const accountName = typeof account.displayName === "string" ? account.displayName : "";
      for (const summary of account.propertySummaries ?? []) {
        if (typeof summary.property !== "string" || !isPropertyName(summary.property)) continue;
        properties.push({
          property: summary.property,
          displayName:
            typeof summary.displayName === "string" && summary.displayName
              ? summary.displayName
              : summary.property,
          account: accountName,
        });
      }
    }
    pageToken = typeof json?.nextPageToken === "string" ? json.nextPageToken : "";
    if (!pageToken) break;
  }
  return properties;
}

function metricNumber(raw: unknown, name: string): number {
  // The Data API returns metric values as strings.
  const value = typeof raw === "string" || typeof raw === "number" ? Number(raw) : NaN;
  if (!Number.isFinite(value)) {
    // A malformed value fails the sync rather than being defaulted.
    throw new ConnectorError("permanent", {
      detail: `runReport returned a non-numeric value for ${name}`,
    });
  }
  return value;
}

/** One `properties.runReport` call. */
export async function runReport(
  ctx: AnalyticsClient,
  property: string,
  input: ReportRequest,
): Promise<ReportResult> {
  if (!isPropertyName(property)) {
    throw new ConnectorError("config", { safeMessage: NO_PROPERTY_ACCESS, detail: "Malformed property name" });
  }
  const body: Record<string, unknown> = {
    dateRanges: [{ startDate: input.startDate, endDate: input.endDate }],
    metrics: input.metrics.map((name) => ({ name })),
    keepEmptyRows: false,
  };
  if (input.dimensions?.length) body.dimensions = input.dimensions.map((name) => ({ name }));
  if (input.limit) body.limit = String(input.limit);
  if (input.orderByMetric) {
    body.orderBys = [{ metric: { metricName: input.orderByMetric }, desc: true }];
  }

  const json = (await request(
    ctx,
    `${GA_DATA_API}/${property}:runReport`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    "POST runReport",
    "property",
  )) as {
    metricHeaders?: Array<{ name?: unknown }>;
    rows?: Array<{
      dimensionValues?: Array<{ value?: unknown }>;
      metricValues?: Array<{ value?: unknown }>;
    }>;
    rowCount?: unknown;
    metadata?: {
      currencyCode?: unknown;
      timeZone?: unknown;
      subjectToThresholding?: unknown;
      samplingMetadatas?: unknown[];
    };
  } | null;

  // Map values by header name, never by assumed position.
  const headers = (json?.metricHeaders ?? []).map((h) => String(h.name ?? ""));
  const rows: ReportRow[] = (json?.rows ?? []).map((raw) => {
    const values = raw.metricValues ?? [];
    if (values.length !== headers.length) {
      throw new ConnectorError("permanent", { detail: "runReport row does not match its metric headers" });
    }
    const metrics: Record<string, number> = {};
    headers.forEach((name, i) => {
      metrics[name] = metricNumber(values[i]?.value, name);
    });
    return {
      dimensions: (raw.dimensionValues ?? []).map((d) => String(d.value ?? "")),
      metrics,
    };
  });

  const rowCount = Number(json?.rowCount);
  const meta = json?.metadata ?? {};
  return {
    rows,
    rowCount: Number.isFinite(rowCount) ? rowCount : rows.length,
    currencyCode: typeof meta.currencyCode === "string" ? meta.currencyCode : undefined,
    timeZone: typeof meta.timeZone === "string" ? meta.timeZone : undefined,
    thresholded: meta.subjectToThresholding === true,
    sampled: Array.isArray(meta.samplingMetadatas) && meta.samplingMetadatas.length > 0,
  };
}

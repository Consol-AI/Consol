/**
 * Google Search Console on the connector framework: read-only Search
 * Analytics (queries, pages, clicks, impressions, CTR, position) for one
 * chosen property → a handful of `gsc_` Facts.
 *
 * The framework owns OAuth (connect, refresh, revoke), credential storage,
 * scheduling, retries, fact writes and health. This file only describes the
 * provider and turns API responses into Facts. See docs/connectors.md.
 */
import {
  listSites,
  NO_PROPERTY_ACCESS,
  querySearchAnalytics,
  readableSites,
  type SearchAnalyticsRow,
  type SearchConsoleClient,
} from "@/lib/connectors/adapters/search-console/api";
import {
  buildSearchConsoleFacts,
  type DimensionResult,
} from "@/lib/connectors/adapters/search-console/facts";
import { ConnectorError, toConnectorError } from "@/lib/connectors/errors";
import type {
  ConnectorAdapter,
  ConnectorContext,
  ConnectorDefaults,
  SyncRange,
} from "@/lib/connectors/types";
export const SEARCH_CONSOLE_KEY = "search-console";
export const WEBMASTERS_READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export const CHOOSE_PROPERTY = "Choose a Search Console property";
const CHOOSE_WINDOW = "Choose a date range of 7, 28 or 90 days";

/** Search Analytics' maximum page size. */
export const DEFAULT_ROW_LIMIT = 25_000;
/** Pages per dimension before giving up on a complete count (quota guard). */
export const MAX_PAGES = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULTS: ConnectorDefaults = {
  scheduleCron: "0 6 * * *", // daily 06:00
  scheduleTimezone: "UTC",
  staleAfterMs: 36 * 60 * 60 * 1000, // 1.5× the daily schedule
  syncWindowDays: 28,
  windowOptions: [7, 28, 90],
  expectedDataLagDays: 3, // Search Console final data runs 2–3 days behind
};

function selectedProperty(config: Record<string, unknown>): string {
  return typeof config.property === "string" ? config.property.trim() : "";
}

function selectedWindow(config: Record<string, unknown>): number {
  const days = Number(config.windowDays);
  return DEFAULTS.windowOptions!.includes(days) ? days : DEFAULTS.syncWindowDays;
}

/** Inclusive day count of a sync range. */
export function rangeDays(range: SyncRange): number {
  const start = Date.parse(`${range.start}T00:00:00Z`);
  const end = Date.parse(`${range.end}T00:00:00Z`);
  return Math.round((end - start) / DAY_MS) + 1;
}

/**
 * Page through one dimension with `rowLimit`/`startRow`. Stops on a short
 * page, or after `maxPages` (then `complete` is false and counts are skipped).
 */
export async function fetchDimension(
  ctx: SearchConsoleClient,
  input: {
    property: string;
    range: SyncRange;
    dimension: "query" | "page";
    rowLimit: number;
    maxPages: number;
    signal?: AbortSignal;
  },
): Promise<DimensionResult> {
  const rows: SearchAnalyticsRow[] = [];
  for (let page = 0; page < input.maxPages; page += 1) {
    if (input.signal?.aborted) throw new ConnectorError("transient", { detail: "Sync cancelled" });
    const batch = await querySearchAnalytics(ctx, input.property, {
      startDate: input.range.start,
      endDate: input.range.end,
      dimensions: [input.dimension],
      rowLimit: input.rowLimit,
      startRow: page * input.rowLimit,
    });
    rows.push(...batch);
    if (batch.length < input.rowLimit) return { rows, complete: true };
  }
  return { rows, complete: false };
}

/** Make sure the property is still readable by the connected account. */
async function assertPropertyAccess(ctx: SearchConsoleClient, property: string): Promise<void> {
  const sites = readableSites(await listSites(ctx));
  if (!sites.some((site) => site.siteUrl === property)) {
    throw new ConnectorError("config", {
      safeMessage: NO_PROPERTY_ACCESS,
      detail: "Selected property is not in sites.list (or is unverified)",
    });
  }
}

export function createSearchConsoleConnector(
  options: { rowLimit?: number; maxPages?: number } = {},
): ConnectorAdapter {
  const rowLimit = Math.max(1, Math.min(DEFAULT_ROW_LIMIT, options.rowLimit ?? DEFAULT_ROW_LIMIT));
  const maxPages = Math.max(1, options.maxPages ?? MAX_PAGES);

  return {
    key: SEARCH_CONSOLE_KEY,
    name: "Google Search Console",
    description:
      "Read-only Search Analytics for one property: clicks, impressions, CTR, average position, top queries and pages. Consol never invents or estimates GSC numbers.",
    factKeyPrefix: "gsc_",

    auth: {
      kind: "oauth2",
      authorizeUrl: GOOGLE_AUTHORIZE_URL,
      tokenUrl: GOOGLE_TOKEN_URL,
      revokeUrl: GOOGLE_REVOKE_URL,
      clientEnv: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
      // Read-only Search Console and nothing else: no sign-in scopes, no writes.
      scopes: { read: [WEBMASTERS_READONLY_SCOPE] },
      // Offline + consent so Google returns a refresh token on every connect.
      authorizeParams: { access_type: "offline", prompt: "consent" },
      // No identity scopes, so label the account by what it can read.
      async describeAccount({ accessToken, fetch }) {
        const sites = readableSites(
          await listSites({ getAccessToken: async () => accessToken, fetch }),
        );
        const n = sites.length;
        return {
          id: SEARCH_CONSOLE_KEY,
          label: `Google account · ${n} Search Console ${n === 1 ? "property" : "properties"}`,
        };
      },
    },

    defaults: DEFAULTS,

    settings: {
      async describe(ctx) {
        const sites = readableSites(await listSites(ctx));
        const property = selectedProperty(ctx.config);
        return [
          {
            name: "property",
            label: "Property",
            help: sites.length
              ? "The Search Console property to read."
              : "No verified properties found for this Google account.",
            kind: "select",
            required: true,
            value: sites.some((s) => s.siteUrl === property) ? property : "",
            options: sites.map((site) => ({ value: site.siteUrl, label: site.siteUrl })),
          },
          {
            name: "windowDays",
            label: "Date range",
            help: "Rolling window ending when Search Console's final data does (about 3 days ago).",
            kind: "select",
            required: true,
            value: String(selectedWindow(ctx.config)),
            options: DEFAULTS.windowOptions!.map((d) => ({
              value: String(d),
              label: `Last ${d} days`,
            })),
          },
        ];
      },

      async validate(ctx, input) {
        const property = (input.property ?? "").trim();
        if (!property) throw new ConnectorError("config", { safeMessage: CHOOSE_PROPERTY });
        const windowDays = Number(input.windowDays ?? DEFAULTS.syncWindowDays);
        if (!DEFAULTS.windowOptions!.includes(windowDays)) {
          throw new ConnectorError("config", { safeMessage: CHOOSE_WINDOW });
        }
        // Re-check against the live list: never trust the submitted value.
        await assertPropertyAccess(ctx, property);
        return { property, windowDays };
      },
    },

    async test(ctx) {
      try {
        await listSites(ctx);
        return { ok: true };
      } catch (raw) {
        const error = toConnectorError(raw);
        return { ok: false, error: { code: error.code, message: error.safeMessage } };
      }
    },

    async sync(ctx: ConnectorContext, { range, signal }) {
      // Read-only: never calls ctx.assertWrite().
      const property = selectedProperty(ctx.config);
      if (!property) throw new ConnectorError("config", { safeMessage: CHOOSE_PROPERTY });
      await assertPropertyAccess(ctx, property);

      // Totals from the dimensionless query: summing rows would undercount
      // because Search Console hides anonymised queries from row data.
      const [totals = null] = await querySearchAnalytics(ctx, property, {
        startDate: range.start,
        endDate: range.end,
      });
      const common = { property, range, rowLimit, maxPages, signal };
      const queries = await fetchDimension(ctx, { ...common, dimension: "query" });
      const pages = await fetchDimension(ctx, { ...common, dimension: "page" });

      const windowDays = rangeDays(range);
      return {
        facts: buildSearchConsoleFacts({ property, range, windowDays, totals, queries, pages }),
        tags: { property, window_days: String(windowDays) },
        dataThrough: range.end,
      };
    },
  };
}

export const searchConsoleConnector = createSearchConsoleConnector();

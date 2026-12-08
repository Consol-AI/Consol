/**
 * Google Analytics (GA4) on the connector framework: read-only Data API
 * reports for one chosen property → a handful of `ga4_` Facts.
 *
 * The framework owns OAuth (connect, refresh, revoke), credential storage,
 * scheduling, retries, fact writes and health. This file only describes the
 * provider and turns API responses into Facts. See docs/connectors.md.
 */
import {
  type AnalyticsClient,
  INVALID_PROPERTY,
  isPropertyName,
  listProperties,
  PROPERTY_NOT_VISIBLE,
  runReport,
  type AnalyticsProperty,
} from "@/lib/connectors/adapters/google-analytics/api";
import {
  buildAnalyticsFacts,
  TOP_N,
  TOTAL_METRICS,
} from "@/lib/connectors/adapters/google-analytics/facts";
import { rangeDays } from "@/lib/connectors/adapters/search-console/adapter";
import { ConnectorError, toConnectorError } from "@/lib/connectors/errors";
import type {
  ConnectorAdapter,
  ConnectorContext,
  ConnectorDefaults,
} from "@/lib/connectors/types";

export const GOOGLE_ANALYTICS_KEY = "google-analytics";
export const ANALYTICS_READONLY_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export const CHOOSE_PROPERTY = "Choose a Google Analytics property";
const CHOOSE_WINDOW = "Choose a date range of 7, 28 or 90 days";

/** Channel groups are a short fixed list; this comfortably holds all of them. */
const CHANNEL_LIMIT = 50;

const DEFAULTS: ConnectorDefaults = {
  scheduleCron: "0 6 * * *", // daily 06:00
  scheduleTimezone: "UTC",
  staleAfterMs: 36 * 60 * 60 * 1000, // 1.5× the daily schedule
  syncWindowDays: 28,
  windowOptions: [7, 28, 90],
  expectedDataLagDays: 2, // GA4 standard properties finish processing within 24–48h
};

function selectedProperty(config: Record<string, unknown>): string {
  return typeof config.property === "string" ? config.property.trim() : "";
}

function selectedWindow(config: Record<string, unknown>): number {
  const days = Number(config.windowDays);
  return DEFAULTS.windowOptions!.includes(days) ? days : DEFAULTS.syncWindowDays;
}

function propertyLabel(p: AnalyticsProperty): string {
  const id = p.property.replace("properties/", "");
  return p.account ? `${p.displayName} — ${p.account} (${id})` : `${p.displayName} (${id})`;
}

/** Make sure the property is still readable by the connected account. */
async function requireProperty(ctx: AnalyticsClient, property: string): Promise<AnalyticsProperty> {
  if (!isPropertyName(property)) {
    throw new ConnectorError("config", {
      safeMessage: INVALID_PROPERTY,
      detail: "Malformed property name",
    });
  }
  const found = (await listProperties(ctx)).find((p) => p.property === property);
  if (!found) {
    throw new ConnectorError("config", {
      safeMessage: PROPERTY_NOT_VISIBLE,
      detail: "Selected property is not in accountSummaries",
    });
  }
  return found;
}

export function createGoogleAnalyticsConnector(): ConnectorAdapter {
  return {
    key: GOOGLE_ANALYTICS_KEY,
    name: "Google Analytics",
    description:
      "Read-only GA4 reports for one property: sessions, users, engagement, key events, top channels, landing pages and sources. Consol never invents or estimates GA numbers.",
    factKeyPrefix: "ga4_",

    auth: {
      kind: "oauth2",
      authorizeUrl: GOOGLE_AUTHORIZE_URL,
      tokenUrl: GOOGLE_TOKEN_URL,
      revokeUrl: GOOGLE_REVOKE_URL,
      clientEnv: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
      // Read-only Analytics and nothing else: no sign-in scopes, no writes.
      scopes: { read: [ANALYTICS_READONLY_SCOPE] },
      // Offline + consent so Google returns a refresh token on every connect.
      authorizeParams: { access_type: "offline", prompt: "consent" },
      // No identity scopes, so label the account by what it can read.
      async describeAccount({ accessToken, fetch }) {
        const n = (await listProperties({ getAccessToken: async () => accessToken, fetch })).length;
        return {
          id: GOOGLE_ANALYTICS_KEY,
          label: `Google account · ${n} Analytics ${n === 1 ? "property" : "properties"}`,
        };
      },
    },

    defaults: DEFAULTS,

    settings: {
      async describe(ctx) {
        const properties = await listProperties(ctx);
        const property = selectedProperty(ctx.config);
        const visible = properties.some((p) => p.property === property);
        return [
          {
            name: "property",
            label: "Property",
            help: !properties.length
              ? "No GA4 properties found for this Google account."
              : property && !visible
                ? `The saved property (${property}) isn't visible to the connected Google account. Grant it Viewer in GA4, or choose another property.`
                : "The GA4 property to read.",
            kind: "select",
            required: true,
            value: visible ? property : "",
            options: properties.map((p) => ({ value: p.property, label: propertyLabel(p) })),
          },
          {
            name: "windowDays",
            label: "Date range",
            help: "Rolling window ending when Google Analytics has finished processing data (about 2 days ago).",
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
        const found = await requireProperty(ctx, property);
        return { property, propertyName: found.displayName, windowDays };
      },

      // After a reconnect (possibly as a different Google account), drop a
      // saved property the new account can't see so the connector asks for a
      // property instead of failing every sync.
      async reconcile(ctx) {
        const property = selectedProperty(ctx.config);
        if (!property) return null;
        const visible =
          isPropertyName(property) &&
          (await listProperties(ctx)).some((p) => p.property === property);
        if (visible) return null;
        const next = { ...ctx.config };
        delete next.property;
        delete next.propertyName;
        return next;
      },
    },

    async test(ctx) {
      try {
        await listProperties(ctx);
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
      const found = await requireProperty(ctx, property);

      const dates = { startDate: range.start, endDate: range.end };
      const step = async <T>(run: () => Promise<T>): Promise<T> => {
        if (signal.aborted) throw new ConnectorError("transient", { detail: "Sync cancelled" });
        return run();
      };

      // Totals from the dimensionless report: summing breakdown rows would
      // double-count users and miss thresholded rows.
      const totals = await step(() =>
        runReport(ctx, property, { ...dates, metrics: [...TOTAL_METRICS] }),
      );
      const channels = await step(() =>
        runReport(ctx, property, {
          ...dates,
          dimensions: ["sessionDefaultChannelGroup"],
          metrics: ["sessions", "engagedSessions", "keyEvents"],
          orderByMetric: "sessions",
          limit: CHANNEL_LIMIT,
        }),
      );
      const landingPages = await step(() =>
        runReport(ctx, property, {
          ...dates,
          dimensions: ["landingPage"],
          metrics: ["sessions", "engagementRate", "keyEvents"],
          orderByMetric: "sessions",
          limit: TOP_N,
        }),
      );
      const sources = await step(() =>
        runReport(ctx, property, {
          ...dates,
          dimensions: ["sessionSourceMedium"],
          metrics: ["sessions", "keyEvents"],
          orderByMetric: "sessions",
          limit: TOP_N,
        }),
      );

      const windowDays = rangeDays(range);
      const reports = [totals, channels, landingPages, sources];
      const tags: Record<string, string> = { property, window_days: String(windowDays) };
      if (totals.timeZone) tags.time_zone = totals.timeZone;
      if (reports.some((r) => r.sampled)) tags.sampled = "true";
      if (reports.some((r) => r.thresholded)) tags.thresholded = "true";

      return {
        facts: buildAnalyticsFacts({
          property,
          propertyName: found.displayName,
          range,
          windowDays,
          totals,
          channels,
          landingPages,
          sources,
        }),
        tags,
        dataThrough: range.end,
      };
    },
  };
}

export const googleAnalyticsConnector = createGoogleAnalyticsConnector();
